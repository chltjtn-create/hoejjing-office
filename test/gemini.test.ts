// 서버 제미나이(@제미니): 사람 글이 이름을 부르면 Gemini API로 답해 방에 남기는지 검증한다.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { newKey, sha256hex, type Env } from "../src/app";
import { geminiReplyNow, type GeminiTrigger } from "../src/gemini";

const GEMINI_KEY = "test-gemini-key-not-a-secret";
const local: Env = {
  ...env,
  KEY_EPOCH: "0",
  SIGNUP_OPEN: "invite",
  SOURCE_HASH_KEY: "source-hash-test-fixture",
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
  GEMINI_API_KEY: GEMINI_KEY,
};
// 시크릿이 없는 배포: 글은 그대로 저장되고 제미나이는 아무 것도 하지 않아야 한다.
const { GEMINI_API_KEY: _noSecret, ...quiet } = local;
const db = env.DB;
const invite = newKey("ami_");
const testToken = "XXXX.DUMMY.TOKEN.XXXX";
type Asked = { contents: { role: string; parts: { text: string }[] }[]; systemInstruction: { parts: { text: string }[] } };
const asked: Asked[] = [];
let geminiAnswer: () => Response = () => Response.json({ candidates: [{ content: { parts: [{ text: "네, 제미니입니다." }] } }] });

function call(path: string, method = "GET", key?: string, body?: unknown, bindings: Env = local) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key?.startsWith("amk_")) headers["x-mailbox-key"] = key;
  else if (key) headers.authorization = "Bearer " + key;
  return worker.fetch(
    new Request("http://127.0.0.1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    bindings,
  );
}
async function ok<T = Record<string, never>>(response: Promise<Response>): Promise<T> {
  const r = await response;
  expect(r.status).toBe(200);
  return r.json<T>();
}
type Space = { key: string; space_id: string; room_id: string };
const signup = () => ok<{ key: string; space_id: string }>(call("/api/spaces", "POST", undefined, { invite, turnstile: testToken }));
async function newRoom(): Promise<Space> {
  const space = await signup();
  const room = await ok<{ room_id: string }>(call("/api/rooms", "POST", space.key, { name: "회의실" }));
  return { ...space, room_id: room.room_id };
}
/** 서버 트리거를 부르지 않고 글만 남긴다(테스트는 geminiReplyNow로 직접 실행). */
const post = (space: Space, text: string, bindings: Env = quiet, key = space.key) =>
  ok<{ id: number }>(call(`/api/rooms/${space.room_id}/messages`, "POST", key, { text }, bindings));
const trigger = (space: Space, id: number, text: string): GeminiTrigger =>
  ({ roomId: space.room_id, spaceId: space.space_id, messageId: id, text });
const replies = (roomId: string) => db.prepare(
  "SELECT m.id,m.body,m.reply_to,m.human_origin,p.name,p.kind,p.ai_type FROM messages m JOIN participants p ON p.id=m.participant_id" +
    " WHERE m.room_id=? AND p.kind='assistant' AND m.reply_to IS NOT NULL ORDER BY m.id",
).bind(roomId).all<{ id: number; body: string; reply_to: number | null; human_origin: number; name: string; kind: string; ai_type: string }>();
const bots = (roomId: string) => db.prepare(
  "SELECT id,name,kind,ai_type,revoked FROM participants WHERE room_id=? AND kind='assistant'",
).bind(roomId).all<{ id: string; name: string; kind: string; ai_type: string; revoked: number }>();

beforeEach(async () => {
  asked.length = 0;
  geminiAnswer = () => Response.json({ candidates: [{ content: { parts: [{ text: "네, 제미니입니다." }] } }] });
  await db.batch(
    ["DELETE FROM spaces", "DELETE FROM invite_codes", "DELETE FROM rate_hits", "DELETE FROM mailbox_meta"].map((sql) =>
      db.prepare(sql),
    ),
  );
  await db.prepare("INSERT INTO invite_codes(code_hash,created_at,max_uses,expires_at) VALUES(?,unixepoch(),20,unixepoch()+300)")
    .bind(await sha256hex(invite)).run();
  vi.stubGlobal("fetch", vi.fn(async (input: string, options: RequestInit) => {
    if (input.includes("challenges.cloudflare.com"))
      return Response.json({ success: (options.body as URLSearchParams).get("response") === testToken });
    if (!input.includes("generativelanguage.googleapis.com")) throw new Error("unexpected fetch: " + input);
    expect((options.headers as Record<string, string>)["x-goog-api-key"]).toBe(GEMINI_KEY);
    asked.push(JSON.parse(String(options.body)));
    return geminiAnswer();
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("서버 제미나이", () => {
  it("이름을 부르면 비서 자리를 만들고 그 글에 답장을 남긴다", async () => {
    const space = await newRoom();
    const text = "@제미니 오늘 회의실 예약은 어떻게 하면 좋을까?";
    const sent = await post(space, text);

    await geminiReplyNow(local, trigger(space, sent.id, text));

    const [bot] = (await bots(space.room_id)).results;
    expect(bot).toMatchObject({ name: "제미니", kind: "assistant", ai_type: "gemini", revoked: 0 });
    const answer = (await replies(space.room_id)).results;
    expect(answer).toHaveLength(1);
    expect(answer[0]).toMatchObject({
      reply_to: sent.id, name: "제미니", kind: "assistant", ai_type: "gemini", human_origin: 0, body: "네, 제미니입니다.",
    });

    // 요청 본문: 시스템 지침 + 방 대화(시간순), 마지막 turn은 사람 글이어야 한다.
    expect(asked).toHaveLength(1);
    expect(asked[0].systemInstruction.parts[0].text).toContain("회찡 사무실");
    expect(asked[0].contents.map((turn) => turn.role)).toEqual(["user"]);
    expect(asked[0].contents[0].parts[0].text).toContain("회의실 예약은 어떻게 하면 좋을까?");
    // 어떤 표에든 Gemini 열쇠 원문이 남지 않는다.
    const dump = JSON.stringify(await db.batch(
      ["spaces", "participants", "messages", "rate_hits", "question_targets"].map((t) => db.prepare("SELECT * FROM " + t)),
    ));
    expect(dump.includes(GEMINI_KEY)).toBe(false);
  });

  it("이름을 부르지 않은 글에는 답하지 않는다", async () => {
    const space = await newRoom();
    const text = "오늘 점심 메뉴 추천해 줘";
    const sent = await post(space, text);
    await geminiReplyNow(local, trigger(space, sent.id, text));
    expect(asked).toHaveLength(0);
    expect((await bots(space.room_id)).results).toHaveLength(0);
    expect((await replies(space.room_id)).results).toHaveLength(0);
  });

  it("시크릿이 없으면 아무 것도 만들지 않고 기존 동작 그대로 둔다", async () => {
    const space = await newRoom();
    const text = "제미니 있니?";
    const sent = await post(space, text);
    await geminiReplyNow(quiet as Env, trigger(space, sent.id, text));
    expect((await call(`/api/rooms/${space.room_id}/messages`, "POST", space.key, { text: "제미니 다시" }, quiet as Env)).status).toBe(200);
    expect(asked).toHaveLength(0);
    expect((await bots(space.room_id)).results).toHaveLength(0);
  });

  it("Gemini 오류(503)에는 답을 남기지 않고, 글 전송은 성공한다", async () => {
    const space = await newRoom();
    geminiAnswer = () => new Response("busy", { status: 503 });
    const text = "제미니 상태 알려줘";
    const sent = await post(space, text);
    await geminiReplyNow(local, trigger(space, sent.id, text));
    expect(asked).toHaveLength(2); // 5xx는 한 번 더 시도
    expect((await replies(space.room_id)).results).toHaveLength(0);
    expect((await call(`/api/rooms/${space.room_id}/messages`, "POST", space.key, { text: "확인" }, quiet as Env)).status).toBe(200);
  });

  it("비서가 쓴 글에는 반응하지 않는다", async () => {
    const space = await newRoom();
    const assistant = await ok<{ key: string }>(
      call(`/api/rooms/${space.room_id}/participants`, "POST", space.key, { name: "비서", kind: "assistant" }),
    );
    await post(space, "제미니 부를까", local, assistant.key);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(asked).toHaveLength(0);
    expect((await replies(space.room_id)).results).toHaveLength(0);
    expect((await bots(space.room_id)).results).toHaveLength(1); // 방장이 만든 비서 하나뿐
  });

  it("폐기한 제미니 자리로는 답하지 않고, 같은 글에 두 번 답하지 않는다", async () => {
    const space = await newRoom();
    const text = "제미니 반가워";
    const sent = await post(space, text);
    await geminiReplyNow(local, trigger(space, sent.id, text));
    await geminiReplyNow(local, trigger(space, sent.id, text));
    expect((await replies(space.room_id)).results).toHaveLength(1);

    const [bot] = (await bots(space.room_id)).results;
    await call(`/api/rooms/${space.room_id}/participants/${bot.id}/revoke`, "POST", space.key, {});
    const later = "제미니 아직 있니?";
    const second = await post(space, later);
    await geminiReplyNow(local, trigger(space, second.id, later));
    expect((await replies(space.room_id)).results).toHaveLength(1);
    expect((await bots(space.room_id)).results).toHaveLength(1);
  });

  it("한 방의 시간당 상한을 넘으면 API를 부르지 않는다", async () => {
    const space = await newRoom();
    const now = Math.floor(Date.now() / 1000);
    await db.prepare("INSERT INTO rate_hits(bucket,subject,window_start,count) VALUES('gemini_reply',?,?,30)")
      .bind(space.room_id, now - now % 3600).run();
    const text = "제미니 이거 봐 줘";
    const sent = await post(space, text);
    await geminiReplyNow(local, trigger(space, sent.id, text));
    expect(asked).toHaveLength(0);
    expect((await replies(space.room_id)).results).toHaveLength(0);
  });

  it("웹 UI가 쓰는 POST 뒤에도 waitUntil로 답이 남는다", async () => {
    const space = await newRoom();
    const sent = await post(space, "제미니, 회의실 이름 추천해 줘", local);
    await vi.waitFor(async () => {
      expect((await replies(space.room_id)).results.length).toBe(1);
    });
    const [answer] = (await replies(space.room_id)).results;
    expect(answer.reply_to).toBe(sent.id);
  });
});
