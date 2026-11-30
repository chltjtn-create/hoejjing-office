// @멘션 자동완성: 입력창 커서 앞이 `@` 또는 `@검색어`이면 방 참가자 목록을 띄우고,
// 고르면 `@이름 `으로 바꿔 넣는다. 기존 전송(Enter)·줄바꿈(Shift+Enter) 동작은 건드리지 않는다.
// - innerHTML / 인라인 style 사용 없음 (엄격 CSP: createElement + classList + CSS 클래스)

import { kindMeta } from "./constants.js?v=2.3.0";
import { buildAvatar, clearNode, el } from "./dom.js?v=2.3.0";
import { participantRoleLabel } from "./participant-avatar.js?v=2.3.0";

/** 한 번에 보여 줄 후보 수 (모바일에서 화면을 덮지 않도록) */
export const MENTION_LIMIT = 6;

const normalize = (value) => String(value ?? "").normalize("NFC").toLowerCase();
const isSpace = (char) => char === undefined || /\s/.test(char);
const isTokenChar = (char) => char !== undefined && !/[\s@]/.test(char);

/**
 * 커서 바로 앞의 @토큰을 찾는다.
 * `@`가 줄/문장의 처음이거나 공백 뒤에 있어야 하고, 토큰에는 공백·줄바꿈·`@`가 들어갈 수 없다.
 * @returns {{ start: number, end: number, query: string } | null} start=@ 위치, end=토큰 끝(치환 범위)
 */
export function mentionQueryAt(text, caret) {
  if (typeof text !== "string" || !text) return null;
  const end = Number.isInteger(caret) && caret >= 0 && caret <= text.length ? caret : text.length;
  const at = end > 0 ? text.lastIndexOf("@", end - 1) : -1;
  if (at < 0) return null;
  if (!isSpace(text[at - 1])) return null;
  const query = text.slice(at + 1, end);
  if (/[\s@]/.test(query)) return null;
  let stop = end;
  while (isTokenChar(text[stop])) stop += 1;
  return { start: at, end: stop, query };
}

/**
 * 참가자 목록에서 검색어에 맞는 후보를 고른다.
 * 이름 앞부분 일치를 먼저, 그다음 이름 안에 포함되는 순서. 폐기된 자리와 빈 이름은 뺀다.
 */
export function mentionCandidates(members, query, { limit = MENTION_LIMIT } = {}) {
  const needle = normalize(query).trim();
  const found = [];
  (Array.isArray(members) ? members : []).forEach((member, order) => {
    if (!member || member.revoked) return;
    const name = String(member.name ?? "").normalize("NFC");
    if (!name) return;
    const key = normalize(name);
    const index = needle ? key.indexOf(needle) : 0;
    if (index < 0) return;
    found.push({ participant: member, name, rank: index === 0 ? 0 : 1, order });
  });
  found.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return found.slice(0, Math.max(1, limit));
}

/** @토큰을 `@이름 `으로 치환한 결과와 새 커서 위치 */
export function applyMention(text, caret, name) {
  const token = mentionQueryAt(text, caret);
  if (!token || !name) return null;
  const insert = `@${String(name).normalize("NFC")} `;
  return {
    text: text.slice(0, token.start) + insert + text.slice(token.end),
    caret: token.start + insert.length,
  };
}

let popupSeq = 0;

/**
 * 입력창 옆에 붙는 @멘션 자동완성 팝업을 만든다.
 * 반환한 node를 입력창과 같은 위치 기준(position: relative) 안에 넣어 두면 위로 뜬다.
 */
export function createMentionAutocomplete(textarea, { candidates = () => [], selfId = () => "" } = {}) {
  const listId = `mention-popup-${++popupSeq}`;
  const node = el("div", {
    id: listId,
    className: "mention-popup",
    role: "listbox",
    "aria-label": "멘션할 참가자",
    hidden: true,
  });

  let rows = [];
  let active = 0;
  let suppressed = "";
  let pointerChosen = false;

  textarea.setAttribute("aria-autocomplete", "list");
  textarea.setAttribute("aria-controls", listId);
  textarea.setAttribute("aria-expanded", "false");

  const isOpen = () => !node.hidden;

  function close() {
    if (node.hidden) return;
    node.hidden = true;
    node.replaceChildren();
    rows = [];
    active = 0;
    textarea.setAttribute("aria-expanded", "false");
    textarea.removeAttribute("aria-activedescendant");
  }

  function highlight(next) {
    if (!rows.length) return;
    active = ((next % rows.length) + rows.length) % rows.length;
    rows.forEach((row, index) => {
      const on = index === active;
      row.node.classList.toggle("is-active", on);
      row.node.setAttribute("aria-selected", String(on));
    });
    const current = rows[active]?.node;
    if (!current) return;
    textarea.setAttribute("aria-activedescendant", current.id);
    if (typeof current.scrollIntoView === "function") current.scrollIntoView({ block: "nearest" });
  }

  function choose(index) {
    const entry = rows[index];
    if (!entry) return;
    const applied = applyMention(textarea.value, textarea.selectionStart ?? textarea.value.length, entry.name);
    if (!applied) {
      close();
      return;
    }
    textarea.value = applied.text;
    close();
    try {
      textarea.setSelectionRange(applied.caret, applied.caret);
    } catch {
      /* 선택 위치를 못 옮겨도 값은 들어갔다 */
    }
    textarea.focus();
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function buildRow(entry, index) {
    const member = entry.participant;
    const kindId = kindMeta(member).id;
    const role = participantRoleLabel(member);
    const row = el(
      "div",
      {
        id: `${listId}-option-${index}`,
        className: "mention-item",
        role: "option",
        "aria-selected": "false",
        onClick: () => {
          if (pointerChosen) {
            pointerChosen = false;
            return;
          }
          choose(index);
        },
      },
      buildAvatar(entry.name, kindId, "avatar-sm", member),
      el("span", { className: "mention-item-name", text: entry.name }),
      role ? el("span", { className: "mention-item-role", text: role }) : null,
    );
    // 터치·마우스: 누르는 순간 기본 동작을 막아 입력창 포커스와 키보드가 유지되게 한다.
    row.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      pointerChosen = true;
      choose(index);
    });
    return row;
  }

  function render(entries) {
    clearNode(node);
    rows = entries.map((entry, index) => ({ node: buildRow(entry, index), name: entry.name }));
    node.append(...rows.map((row) => row.node));
    node.hidden = false;
    textarea.setAttribute("aria-expanded", "true");
    active = 0;
    rows.forEach((row, index) => {
      const on = index === 0;
      row.node.classList.toggle("is-active", on);
      row.node.setAttribute("aria-selected", String(on));
    });
    if (rows[0]) textarea.setAttribute("aria-activedescendant", rows[0].node.id);
  }

  function refresh() {
    const caret = textarea.selectionStart ?? textarea.value.length;
    const token = mentionQueryAt(textarea.value, caret);
    if (!token) {
      suppressed = "";
      close();
      return;
    }
    const key = `${token.start}:${token.query}`;
    if (key === suppressed) {
      close();
      return;
    }
    const skipId = String(selfId?.() || "");
    const members = (candidates?.() ?? []).filter((member) => member && !member.revoked && member.participant_id !== skipId);
    const entries = mentionCandidates(members, token.query);
    if (!entries.length) {
      close();
      return;
    }
    render(entries);
  }

  function onKeyDown(event) {
    if (!isOpen() || event.defaultPrevented) return;
    // 한글 조합 중 Enter는 조합을 끝내는 키다. 여기서 가로채지 않는다.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      highlight(active + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      highlight(active - 1);
    } else if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      const caret = textarea.selectionStart ?? textarea.value.length;
      const token = mentionQueryAt(textarea.value, caret);
      suppressed = token ? `${token.start}:${token.query}` : "";
      close();
    }
  }

  function onInput() {
    refresh();
  }

  function onBlur() {
    close();
  }

  textarea.addEventListener("input", onInput);
  textarea.addEventListener("keydown", onKeyDown);
  textarea.addEventListener("blur", onBlur);

  return {
    node,
    refresh,
    close,
    isOpen,
    destroy() {
      close();
      textarea.removeEventListener("input", onInput);
      textarea.removeEventListener("keydown", onKeyDown);
      textarea.removeEventListener("blur", onBlur);
    },
  };
}
