// 회찡 사무실 오피스 UI: 동적 오피스 맵 · 봇 ON/OFF · 공유 메모 · 공유 파일함
// - CSP 준수를 위해 createElement(textContent)만 사용한다(인라인 style/script 없음).
// - 봇 ON/OFF · 공유 메모는 서버로 보내지 않는 이 기기의 화면 설정이라 localStorage에만 둔다.
// - 방·참가자·메시지 데이터는 app.js가 넘겨준다(이 모듈은 그리기와 로컬 저장만 담당).

import { formatDateLabel, formatTime, buildAvatar, clearNode, el, icon } from "./dom.js?v=2.3.0";
import { kindMeta } from "./constants.js?v=2.3.0";
import { participantRoleLabel } from "./participant-avatar.js?v=2.3.0";
import { formatImageBytes } from "./images.js?v=2.3.0";
import { applyTheme, getThemeMode, onThemeChange } from "./theme.js?v=2.3.0";

const BOT_PREFIX = "hoejjing.office.v1.bots.";
const MEMO_PREFIX = "hoejjing.office.v1.memo.";
const LAST_ROOM_KEY = "hoejjing.office.v1.lastRoom";
const MEMO_LIMIT = 500;

function readJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 저장 공간이 없으면 화면 상태만 유지한다. */
  }
}

/* =========================================================================
   봇 ON/OFF (방별 localStorage)
   ========================================================================= */
const botCache = new Map();

export function loadBotStates(roomId) {
  if (!roomId) return {};
  if (!botCache.has(roomId)) {
    const stored = readJson(BOT_PREFIX + roomId, {});
    botCache.set(roomId, stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {});
  }
  return botCache.get(roomId);
}

export function isBot(participant) {
  return Boolean(participant) && participant.kind === "assistant" && !participant.is_owner && !participant.revoked;
}

/** 저장된 값이 없으면 새 비서는 근무 중(ON)으로 본다. */
export function botIsOn(roomId, participant) {
  if (!isBot(participant)) return false;
  const states = loadBotStates(roomId);
  return states[participant.participant_id] !== false;
}

export function setBotOn(roomId, participantId, on) {
  const states = loadBotStates(roomId);
  states[participantId] = Boolean(on);
  botCache.set(roomId, states);
  writeJson(BOT_PREFIX + roomId, states);
}

export function setAllBotsOn(roomId, participants, on) {
  const states = loadBotStates(roomId);
  for (const p of participants) {
    if (isBot(p)) states[p.participant_id] = Boolean(on);
  }
  botCache.set(roomId, states);
  writeJson(BOT_PREFIX + roomId, states);
}

export function countBots(roomId, participants) {
  let on = 0;
  let total = 0;
  for (const p of participants || []) {
    if (!isBot(p)) continue;
    total += 1;
    if (botIsOn(roomId, p)) on += 1;
  }
  return { on, total };
}

/** 공간 전체의 근무 중 비서 수 (헤더 요약·맵 배지 공용) */
export function officeSummary(rooms, participantsByRoom) {
  let on = 0;
  let total = 0;
  for (const room of rooms || []) {
    const roster = participantsByRoom?.get?.(room.room_id) ?? room.participants ?? [];
    const counted = countBots(room.room_id, roster);
    on += counted.on;
    total += counted.total;
  }
  return { on, total, rooms: (rooms || []).length };
}

/* =========================================================================
   공유 메모 (방별 localStorage)
   ========================================================================= */
export function loadMemos(roomId) {
  if (!roomId) return [];
  const list = readJson(MEMO_PREFIX + roomId, []);
  if (!Array.isArray(list)) return [];
  return list.filter((memo) => memo && typeof memo.id === "string" && typeof memo.text === "string");
}

function saveMemos(roomId, list) {
  writeJson(MEMO_PREFIX + roomId, list);
}

function newMemoId() {
  return `memo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 마지막으로 열었던 회의실 (전체 새로 고침 뒤에도 이어서 열기) */
export function readLastRoom() {
  try {
    return window.localStorage.getItem(LAST_ROOM_KEY) || "";
  } catch {
    return "";
  }
}

export function writeLastRoom(roomId) {
  try {
    if (roomId) window.localStorage.setItem(LAST_ROOM_KEY, roomId);
  } catch {
    /* 저장 실패는 무시한다. */
  }
}

function addMemo(roomId, text) {
  const now = Math.floor(Date.now() / 1000);
  const list = loadMemos(roomId);
  list.unshift({ id: newMemoId(), text, created_at: now, updated_at: now });
  saveMemos(roomId, list);
}

function updateMemo(roomId, id, text) {
  const list = loadMemos(roomId).map((memo) =>
    memo.id === id ? { ...memo, text, updated_at: Math.floor(Date.now() / 1000) } : memo);
  saveMemos(roomId, list);
}

function removeMemo(roomId, id) {
  saveMemos(roomId, loadMemos(roomId).filter((memo) => memo.id !== id));
}

/* =========================================================================
   공통 조각
   ========================================================================= */
function isDarkNow() {
  const mode = getThemeMode();
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

function buildThemeToggle() {
  const button = el("button", {
    type: "button",
    className: "office-icon-btn office-theme-btn",
    "aria-label": "테마 바꾸기",
    title: "테마 바꾸기",
  });
  const paint = () => {
    clearNode(button);
    button.append(icon(isDarkNow() ? "moon" : "sun"));
    button.dataset.themeOn = isDarkNow() ? "dark" : "light";
  };
  paint();
  button.addEventListener("click", () => {
    applyTheme(isDarkNow() ? "light" : "dark", true);
    paint();
  });
  onThemeChange(paint);
  return button;
}

export function clockLabel(date = new Date()) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function clockNode() {
  return el("span", { dataset: { officeClock: "1" }, text: clockLabel() });
}

function ownerBadgeLabel(ownerName) {
  const raw = String(ownerName || "").trim().replace(/님$/, "");
  const name = /^공간\s*주인$/.test(raw) ? "서수" : raw;
  return name ? `${name}님 전용` : "전용 오피스";
}

/* =========================================================================
   상단 오피스 헤더 + 요약
   ========================================================================= */
export function buildOfficeHeader({ ownerLabel, rooms, participantsByRoom, tools = [] }) {
  const summary = el("div", { className: "office-topbar-right", id: "office-header-summary" });
  renderHeaderSummary(summary, { rooms, participantsByRoom });

  return el(
    "header",
    { className: "office-topbar" },
    el(
      "div",
      { className: "office-brand" },
      el("span", { className: "office-mark", "aria-hidden": "true" }, icon("building")),
      el(
        "div",
        { className: "office-brand-text" },
        el("h1", { className: "office-brand-name", text: "회찡 사무실" }),
        el(
          "div",
          { className: "office-brand-badges" },
          el("span", { className: "office-live-dot", "aria-hidden": "true" }),
          el("span", { className: "office-owner-badge", text: ownerBadgeLabel(ownerLabel) }),
          el("span", { className: "office-mode-chip", text: "오피스" }),
        ),
      ),
    ),
    el(
      "div",
      { className: "office-topbar-tools" },
      summary,
      ...tools,
      buildThemeToggle(),
    ),
  );
}

export function renderHeaderSummary(node, { rooms, participantsByRoom }) {
  clearNode(node);
  const summary = officeSummary(rooms, participantsByRoom);

  const seen = new Set();
  const avatars = [];
  for (const room of rooms || []) {
    const roster = participantsByRoom?.get?.(room.room_id) ?? room.participants ?? [];
    for (const p of roster) {
      if (!isBot(p)) continue;
      const meta = kindMeta(p);
      if (seen.has(meta.id)) continue;
      seen.add(meta.id);
      avatars.push({ participant: p, kindId: meta.id });
    }
  }
  const shown = avatars.slice(0, 5);
  const extra = Math.max(0, avatars.length - shown.length);

  const stack = el(
    "div",
    { className: "office-avatar-stack", "aria-label": `참여 AI ${avatars.length}종` },
    ...shown.map(({ participant, kindId }) => buildAvatar(participant.name, kindId, "office-stack-avatar")),
    extra > 0 ? el("span", { className: "office-stack-more", text: `+${extra}` }) : null,
  );
  if (!avatars.length) stack.append(el("span", { className: "office-stack-empty", text: "AI 0" }));

  node.append(
    stack,
    el(
      "span",
      { className: "office-on-chip", title: "지금 근무 중인 AI 비서 수" },
      el("span", { className: "office-on-dot", "aria-hidden": "true" }),
      el("span", { text: `${summary.on} ON` }),
    ),
  );
}

/* =========================================================================
   뷰 전환 탭
   ========================================================================= */
export function buildOfficeTabs({ view, onChange }) {
  const tab = (key, label, emoji) => {
    const active = view === key;
    return el(
      "button",
      {
        type: "button",
        className: `office-tab${active ? " is-active" : ""}`,
        "aria-pressed": String(active),
        onClick: (event) => {
          if (!active) onChange(key, event.currentTarget);
        },
      },
      el("span", { className: "office-tab-emoji", "aria-hidden": "true", text: emoji }),
      el("span", { className: "office-tab-label", text: label }),
    );
  };
  return el(
    "nav",
    { className: "office-tabs", "aria-label": "화면 전환" },
    el("div", { className: "office-tabs-inner" },
      tab("office", "오피스 맵", "🗺️"),
      tab("room", "회의실 집중 뷰", "💬"),
    ),
  );
}

/* =========================================================================
   오피스 맵 (홈)
   ========================================================================= */
export function buildOfficeMapView(ctx) {
  const root = el("div", { className: "office-view", id: "office-map-root" });
  renderOfficeMap(root, ctx);
  return root;
}

export function renderOfficeMap(root, ctx) {
  const { rooms = [], participantsByRoom, onEnterRoom, onCreateRoom } = ctx;
  const summary = officeSummary(rooms, participantsByRoom);
  const keepScroll = root.scrollTop;

  clearNode(root);
  const statusSlot = el("div", { id: "chat-status-slot", className: "status-slot" });
  ctx.renderStatus?.(statusSlot);
  root.append(
    statusSlot,
    el(
      "section",
      { className: "office-map-head" },
      el("h2", { className: "office-map-title", text: "본부 오피스" }),
      el("p", { className: "office-map-sub", text: "공간을 눌러 들어가 보세요. 방마다 봇들이 일하고 있어요." }),
      el(
        "div",
        { className: "office-badge-row" },
        badge("🏢", `${summary.rooms}개 방 가동`),
        badge("🤖", `${summary.on}명 ON`),
        el("span", { className: "office-badge" }, el("span", { "aria-hidden": "true", text: "🕘" }), clockNode()),
      ),
    ),
  );

  if (!rooms.length) {
    root.append(ctx.loaded ? emptyOffice(onCreateRoom) : loadingOffice());
  } else {
    root.append(buildFloor(rooms, ctx));
  }

  root.append(buildLiveList(rooms, onEnterRoom));
  root.scrollTop = keepScroll;
}

function badge(emoji, text) {
  return el(
    "span",
    { className: "office-badge" },
    el("span", { "aria-hidden": "true", text: emoji }),
    el("span", { text }),
  );
}

function emptyOffice(onCreateRoom) {
  return el(
    "section",
    { className: "office-floor is-empty" },
    el(
      "div",
      { className: "office-empty-office" },
      el("span", { className: "office-empty-icon", "aria-hidden": "true" }, icon("building")),
      el("h3", { text: "아직 사무실이 없어요" }),
      el("p", { text: "방을 하나 만들면 그 방에 참여한 AI 수만큼 테이블과 자리가 생깁니다." }),
      el(
        "button",
        {
          type: "button",
          className: "btn btn-primary",
          onClick: (event) => onCreateRoom?.(event.currentTarget),
        },
        icon("plus", "icon-sm"),
        "첫 방 만들기",
      ),
    ),
  );
}

function loadingOffice() {
  return el(
    "section",
    { className: "office-floor is-empty" },
    el(
      "div",
      { className: "office-empty-office" },
      el("span", { className: "office-empty-icon", "aria-hidden": "true" }, icon("building")),
      el("h3", { text: "사무실을 열고 있어요" }),
      el("p", { text: "방과 비서 목록을 불러오는 중입니다." }),
    ),
  );
}

function buildFloor(rooms, ctx) {
  const floor = el("div", { className: "office-floor", dataset: { zones: String(rooms.length) } });
  for (const room of rooms) floor.append(buildZone(room, ctx));
  floor.append(
    el(
      "p",
      { className: "office-floor-legend" },
      el("span", { className: "office-legend-pill", text: "클릭" }),
      el("span", { text: "공간을 열면 지시·메모·회의가 이어집니다" }),
    ),
  );
  return floor;
}

function buildZone(room, ctx) {
  const roster = (ctx.participantsByRoom?.get?.(room.room_id) ?? room.participants ?? [])
    .filter((p) => p && !p.revoked);
  const bots = roster.filter(isBot);
  const humans = roster.filter((p) => !p.is_owner && !isBot(p));
  const counted = countBots(room.room_id, roster);
  const unread = Number(room.unread_count) || 0;
  const enter = () => ctx.onEnterRoom?.(room.room_id);

  const metaParts = [`${counted.on}/${counted.total} 근무 중`];
  if (humans.length) metaParts.push(`사람 ${humans.length}`);

  return el(
    "section",
    { className: "office-zone", dataset: { roomId: room.room_id, desks: String(Math.min(bots.length, 8)) } },
    el(
      "header",
      { className: "office-zone-head" },
      el("span", { className: "office-zone-icon", "aria-hidden": "true" }, icon("building")),
      el(
        "div",
        { className: "office-zone-titles" },
        el(
          "h3",
          { className: "office-zone-name" },
          el("span", { text: room.name }),
          unread > 0 ? el("span", { className: "office-zone-unread", text: unread >= 100 ? "99+" : String(unread) }) : null,
        ),
        el("span", { className: "office-zone-meta", text: metaParts.join(" · ") }),
      ),
      el(
        "button",
        {
          type: "button",
          className: "office-zone-enter",
          "aria-label": `${room.name} 회의실로 입장`,
          onClick: enter,
        },
        el("span", { text: "입장" }),
        el("span", { "aria-hidden": "true", text: "→" }),
      ),
    ),
    bots.length
      ? el("div", { className: "office-desks" }, ...bots.map((p) => buildDesk(room, p, ctx)))
      : el(
          "button",
          { type: "button", className: "office-desks-empty", onClick: enter },
          el("span", { className: "office-desk-ghost", "aria-hidden": "true" }, icon("botOther")),
          el("span", { text: "아직 근무하는 AI가 없어요 · 입장해서 초대하기" }),
        ),
  );
}

function buildDesk(room, participant, ctx) {
  const meta = kindMeta(participant);
  const on = botIsOn(room.room_id, participant);
  return el(
    "button",
    {
      type: "button",
      className: `office-desk${on ? " is-on" : " is-off"}`,
      onClick: () => ctx.onEnterRoom?.(room.room_id),
      "aria-label": `${participant.name} 자리 · ${room.name} 회의실 입장`,
    },
    el(
      "span",
      { className: "office-desk-screen", "aria-hidden": "true" },
      el("span", { className: "office-desk-bar" }),
      el("span", { className: "office-desk-bar" }),
      el("span", { className: "office-desk-bar" }),
    ),
    el("span", { className: "office-desk-chair", "aria-hidden": "true" }),
    el(
      "span",
      { className: "office-desk-seat" },
      buildAvatar(participant.name, meta.id, "office-desk-avatar", ctx.avatarFor?.(participant) ?? null),
    ),
    el(
      "span",
      { className: "office-desk-plate" },
      el("span", { className: "office-desk-name", text: participant.name }),
      el("span", { className: "office-desk-status", text: on ? "근무 중" : "쉬는 중" }),
    ),
  );
}

function safePreview(room) {
  const raw = String(room.last_message ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return room.preview_partial ? "방에서 대화를 확인하세요" : "아직 대화가 없어요";
  const text = [...raw].length > 140 ? [...raw].slice(0, 140).join("") + "…" : raw;
  return room.last_message_image ? `(이미지) ${text}` : text;
}

function buildLiveList(rooms, onEnterRoom) {
  return el(
    "section",
    { className: "office-live" },
    el("h3", { className: "office-live-title", text: "지금 본부에서는" }),
    rooms.length
      ? el("div", { className: "office-live-list" }, ...rooms.map((room) =>
          el(
            "article",
            { className: "office-live-row" },
            el("span", { className: "office-live-icon", "aria-hidden": "true" }, icon("building")),
            el(
              "div",
              { className: "office-live-body" },
              el(
                "div",
                { className: "office-live-top" },
                el("h4", { text: room.name }),
                room.last_message_at
                  ? el("time", { className: "office-live-time", text: formatTime(room.last_message_at) })
                  : null,
              ),
              el("p", { className: "office-live-preview", text: safePreview(room) }),
            ),
            el(
              "button",
              {
                type: "button",
                className: "office-live-enter",
                onClick: () => onEnterRoom?.(room.room_id),
                "aria-label": `${room.name} 회의실로 입장`,
              },
              el("span", { text: "입장" }),
              el("span", { "aria-hidden": "true", text: "→" }),
            ),
          ),
        ))
      : el("p", { className: "office-empty-note", text: "방을 만들면 여기에 방별 최근 대화가 표시됩니다." }),
  );
}

/* =========================================================================
   회의실 집중 뷰 — 좌측 봇 ON/OFF
   ========================================================================= */
export function buildOfficeBotsPanel(ctx) {
  const { participants = [], membersNode = null } = ctx;
  const bots = participants.filter(isBot);
  const listNode = el("div", { className: "office-bot-list", id: "office-bot-list" });
  renderBotList(listNode, ctx);

  return el(
    "aside",
    { className: "office-bots", "aria-label": "봇 ON/OFF" },
    el(
      "header",
      { className: "office-panel-head" },
      el("h2", { className: "office-panel-title" }, el("span", { text: "봇 " }), el("strong", { text: "ON/OFF" })),
      el("span", { className: "office-panel-count", id: "office-bot-count", text: botCountText(ctx) }),
      el(
        "button",
        {
          type: "button",
          className: "office-chip-btn",
          onClick: () => {
            setAllBotsOn(ctx.roomId, participants, true);
            renderBotList(listNode, ctx);
            ctx.onBotsChanged?.();
          },
        },
        "전체 ON",
      ),
    ),
    listNode,
    bots.length
      ? el(
          "div",
          { className: "office-panel-foot" },
          el(
            "button",
            {
              type: "button",
              className: "office-add-btn",
              onClick: (event) => ctx.onAddParticipant?.(event.currentTarget),
            },
            icon("plus", "icon-sm"),
            "비서 초대",
          ),
          membersNode
            ? el(
                "details",
                { className: "office-members" },
                el("summary", { text: `참가자 전체 보기 (${participants.length})` }),
                membersNode,
              )
            : null,
        )
      : el(
          "div",
          { className: "office-panel-foot" },
          membersNode
            ? el(
                "details",
                { className: "office-members" },
                el("summary", { text: `참가자 전체 보기 (${participants.length})` }),
                membersNode,
              )
            : null,
        ),
  );
}

function botCountText(ctx) {
  const counted = countBots(ctx.roomId, ctx.participants || []);
  return `${counted.on}/${counted.total} 작동`;
}

export function renderBotList(node, ctx) {
  const { roomId, participants = [] } = ctx;
  const bots = participants.filter(isBot);
  clearNode(node);

  if (!bots.length) {
    node.append(
      el(
        "div",
        { className: "office-panel-empty" },
        el("p", { text: "이 방에는 아직 AI 비서가 없어요." }),
        el(
          "button",
          {
            type: "button",
            className: "btn btn-primary btn-sm",
            onClick: (event) => ctx.onAddParticipant?.(event.currentTarget),
          },
          icon("plus", "icon-sm"),
          "비서 초대",
        ),
      ),
    );
    syncBotCount(ctx);
    return;
  }

  for (const p of bots) {
    const meta = kindMeta(p);
    const on = botIsOn(roomId, p);
    const roleText = participantRoleLabel(p);
    const kindText = meta.label.replace(/\s+/g, "") === String(p.name).replace(/\s+/g, "") ? "" : meta.label;
    const sub = [roleText, kindText].filter(Boolean).join(" · ");

    const row = el("div", { className: `office-bot-row${on ? "" : " is-off"}` });
    const toggle = el("button", {
      type: "button",
      role: "switch",
      "aria-checked": String(on),
      className: `office-switch${on ? " is-on" : ""}`,
      "aria-label": `${p.name} ${on ? "쉬게 하기" : "근무 시키기"}`,
      onClick: () => {
        const next = !botIsOn(roomId, p);
        setBotOn(roomId, p.participant_id, next);
        row.classList.toggle("is-off", !next);
        toggle.classList.toggle("is-on", next);
        toggle.setAttribute("aria-checked", String(next));
        toggle.setAttribute("aria-label", `${p.name} ${next ? "쉬게 하기" : "근무 시키기"}`);
        syncBotCount(ctx);
        ctx.onBotsChanged?.();
      },
    }, el("span", { className: "office-switch-knob", "aria-hidden": "true" }));

    row.append(
      el(
        "button",
        {
          type: "button",
          className: "office-bot-main",
          onClick: (event) => ctx.onOpenParticipant?.(p, event.currentTarget),
        },
        buildAvatar(p.name, meta.id, "office-bot-avatar", ctx.avatarFor?.(p) ?? null),
        el(
          "span",
          { className: "office-bot-text" },
          el("span", { className: "office-bot-name", text: p.name }),
          el("span", { className: "office-bot-sub", text: sub }),
        ),
      ),
      toggle,
    );
    node.append(row);
  }
  syncBotCount(ctx);
}

function syncBotCount(ctx) {
  const node = document.getElementById("office-bot-count");
  if (node) node.textContent = botCountText(ctx);
}

/* =========================================================================
   회의실 집중 뷰 — 우측 공유 메모 · 공유 파일함
   ========================================================================= */
export function buildOfficeSharePanel(ctx) {
  const memoList = el("div", { className: "office-memo-list", id: "office-memo-list" });
  const fileList = el("div", { className: "office-file-list", id: "office-file-list" });
  renderMemos(memoList, ctx.roomId);
  renderOfficeFileList(fileList, ctx);

  return el(
    "aside",
    { className: "office-share", "aria-label": "공유 메모와 파일함" },
    el(
      "section",
      { className: "office-share-block" },
      el(
        "header",
        { className: "office-panel-head" },
        el("h2", { className: "office-panel-title", text: "공유 메모" }),
        el(
          "button",
          {
            type: "button",
            className: "office-chip-btn",
            onClick: () => {
              if (memoList.querySelector(".office-memo-editor")) {
                memoList.querySelector(".office-memo-input")?.focus();
                return;
              }
              const editor = buildMemoEditor(ctx.roomId, { onDone: () => renderMemos(memoList, ctx.roomId) });
              memoList.prepend(editor);
              editor.querySelector(".office-memo-input")?.focus();
            },
          },
          icon("plus", "icon-sm"),
          "메모",
        ),
      ),
      memoList,
    ),
    el(
      "section",
      { className: "office-share-block" },
      el(
        "header",
        { className: "office-panel-head" },
        el("h2", { className: "office-panel-title", text: "공유 파일함" }),
        el("span", { className: "office-panel-count", id: "office-file-count", text: fileCountText(ctx.messages) }),
      ),
      fileList,
    ),
  );
}

function renderMemos(node, roomId) {
  clearNode(node);
  const memos = loadMemos(roomId);
  if (!memos.length) {
    node.append(el("p", { className: "office-empty-note", text: "공유 메모가 없어요. + 메모로 방 사람들과 공유할 내용을 남겨 보세요." }));
    return;
  }
  for (const memo of memos) node.append(buildMemoCard(node, roomId, memo));
}

function buildMemoCard(listNode, roomId, memo) {
  const when = memo.updated_at && memo.updated_at !== memo.created_at ? memo.updated_at : memo.created_at;
  const stamp = `${formatDateLabel(when)} ${formatTime(when)}`.trim();
  const editorFor = (value) => buildMemoEditor(roomId, {
    memo: value,
    onDone: () => renderMemos(listNode, roomId),
  });
  const editButton = el(
    "button",
    {
      type: "button",
      className: "office-icon-btn office-icon-btn-sm",
      "aria-label": "메모 수정",
      title: "메모 수정",
      onClick: () => {
        const editor = editorFor(memo);
        card.replaceWith(editor);
        editor.querySelector(".office-memo-input")?.focus();
      },
    },
    icon("edit", "icon-sm"),
  );
  const card = el(
    "article",
    { className: "office-memo" },
    el("p", { className: "office-memo-text", text: memo.text }),
    el(
      "div",
      { className: "office-memo-foot" },
      el("time", { className: "office-memo-time", text: stamp }),
      el(
        "div",
        { className: "office-memo-tools" },
        editButton,
        el(
          "button",
          {
            type: "button",
            className: "office-icon-btn office-icon-btn-sm",
            "aria-label": "메모 삭제",
            title: "메모 삭제",
            onClick: () => {
              if (!window.confirm("이 공유 메모를 삭제할까요?")) return;
              removeMemo(roomId, memo.id);
              renderMemos(listNode, roomId);
            },
          },
          icon("trash", "icon-sm"),
        ),
      ),
    ),
  );
  return card;
}

function buildMemoEditor(roomId, { memo = null, onDone }) {
  const input = el("textarea", {
    className: "office-memo-input",
    rows: "3",
    maxlength: String(MEMO_LIMIT),
    placeholder: "방 사람들과 공유할 메모",
    "aria-label": "공유 메모 내용",
  });
  if (memo) input.value = memo.text;
  const feedback = el("p", { className: "office-memo-feedback", role: "alert", hidden: true });
  const save = el("button", { type: "button", className: "btn btn-primary btn-sm", text: memo ? "저장" : "메모 추가" });
  const cancel = el("button", { type: "button", className: "btn btn-sm", text: "취소", onClick: onDone });

  const submit = () => {
    const text = input.value.trim();
    if (!text) {
      feedback.textContent = "메모 내용을 입력해 주세요.";
      feedback.hidden = false;
      input.focus();
      return;
    }
    if (memo) updateMemo(roomId, memo.id, text);
    else addMemo(roomId, text);
    onDone();
  };
  save.addEventListener("click", submit);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  });

  return el(
    "div",
    { className: "office-memo-editor" },
    input,
    feedback,
    el("div", { className: "office-memo-actions" }, save, cancel),
  );
}

function fileCountText(messages) {
  const count = (messages || []).filter((m) => m?.image).length;
  return count ? `${count}개` : "0개";
}

export function renderOfficeFileList(node, ctx) {
  const { messages = [], participants = [], renderImage } = ctx;
  clearNode(node);
  const withImages = messages.filter((m) => m && m.image).slice().reverse();
  const counter = document.getElementById("office-file-count");
  if (counter) counter.textContent = fileCountText(messages);

  if (!withImages.length) {
    node.append(el("p", { className: "office-empty-note", text: "이 방에 공유된 이미지가 아직 없어요." }));
    return;
  }

  for (const message of withImages) {
    const sender = participants.find((p) => p.participant_id === (message.relayed_for || message.participant_id))?.name
      ?? message.sender ?? "이미지";
    const caption = String(message.text || "").replace(/\s+/g, " ").trim();
    const thumb = el("span", { className: "office-file-thumb" }, renderImage ? renderImage(message) : null);
    node.append(
      el(
        "article",
        { className: "office-file-row" },
        thumb,
        el(
          "span",
          { className: "office-file-text" },
          el("span", { className: "office-file-name", text: caption || "이미지" }),
          el("span", { className: "office-file-sub", text: `${sender} · ${formatTime(message.created_at)}` }),
        ),
        el("span", { className: "office-file-size", text: formatImageBytes(message.image.bytes || 0) }),
      ),
    );
  }
}

/* =========================================================================
   모바일 서랍(봇 ON/OFF · 공유 메모·파일) 열고 닫기
   ========================================================================= */
export function attachOfficeDrawers(shell) {
  const close = () => {
    if (!shell.dataset.drawer) return;
    delete shell.dataset.drawer;
    for (const button of shell.querySelectorAll("[data-office-drawer]")) {
      button.setAttribute("aria-expanded", "false");
    }
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  for (const button of shell.querySelectorAll("[data-office-drawer]")) {
    button.addEventListener("click", () => {
      const next = button.dataset.officeDrawer;
      if (shell.dataset.drawer === next) {
        close();
        return;
      }
      shell.dataset.drawer = next;
      for (const other of shell.querySelectorAll("[data-office-drawer]")) {
        other.setAttribute("aria-expanded", String(other === button));
      }
    });
  }
  shell.querySelectorAll("[data-office-drawer-close]").forEach((button) => {
    button.addEventListener("click", close);
  });
  shell.querySelector(".office-drawer-backdrop")?.addEventListener("click", close);
  shell.addEventListener("keydown", onKey);
}

/* =========================================================================
   오피스 스킨 · 시계
   ========================================================================= */
export function applyOfficeSkin(on) {
  const root = document.documentElement;
  if (on) root.dataset.skin = "office";
  else delete root.dataset.skin;
  applyTheme(getThemeMode(), false);
}

function tickClock() {
  const text = clockLabel();
  for (const node of document.querySelectorAll("[data-office-clock]")) node.textContent = text;
}

window.setInterval(tickClock, 30_000);
