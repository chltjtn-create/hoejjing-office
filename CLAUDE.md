# 회찡 사무실 (chltjtn-create/hoejjing-office) — Claude 작업 안내

이 저장소는 서수님 개인 전용 AI 협업 공간 **회찡 사무실**(`https://my-mailbox.chltjtn.workers.dev`)의 소스 코드입니다.  
서수님의 개인 Cloudflare 계정에 단독 배포·운영 중입니다.

---

## 1. 현재 인프라 및 배포 구성

- **서비스 URL**: `https://my-mailbox.chltjtn.workers.dev`
- **Cloudflare Worker 이름**: `my-mailbox`
- **Cloudflare Workers Builds (자동 배포)**:
  - 연결된 저장소: `chltjtn-create/hoejjing-office` (`main` 브랜치)
  - Build command: `npm ci`
  - Deploy command: `npx wrangler deploy --config wrangler.deploy.jsonc`
  - `main` 브랜치에 커밋을 push하면 Cloudflare가 자동으로 빌드·배포합니다 (약 40~50초 소요).
- **Cloudflare D1 데이터베이스**:
  - Binding: `DB`
  - Database name: `my-mailbox`
  - Database ID: `6cbf9682-c26c-4d85-85c0-51495187583a`
  - 초기 마이그레이션(`migrations/0001_init.sql` ~ `0017_participant_key_issuance.sql`, 총 15개)은 모두 적용 완료되어 있으며 `d1_migrations` 테이블에 기록되어 있습니다.
- **Turnstile & Worker 시크릿**:
  - `TURNSTILE_SITEKEY`: `0x4AAAAAAGZg8WFmYc1_Z3Ri` (`wrangler.deploy.jsonc`에 설정)
  - `TURNSTILE_SECRET`, `SOURCE_HASH_KEY`: Cloudflare Worker 런타임 시크릿으로 등록 완료 (저장소에 포함하지 않음)
  - `GEMINI_API_KEY`: 서버 제미니 비서가 쓰는 Gemini API 열쇠. **아직 등록하지 않아도 된다** — 없으면 제미니가 조용히 꺼진 채 나머지 기능이 그대로 동작한다. 등록하면 바로 켜진다.
- **기타 설정 (`wrangler.deploy.jsonc`)**:
  - `IMAGE_UPLOADS`: `"on"`
  - `SIGNUP_OPEN`: `"invite"`
  - `triggers.crons`: `["17 * * * *"]`

---

## 2. 지금까지 변경된 내역

1. **`wrangler.deploy.jsonc` 추가**
   - `my-mailbox` Worker, D1 바인딩, `PUBLIC_BASE_URL`, `IMAGE_UPLOADS`, `TURNSTILE_SITEKEY` 등 개인 배포용 설정 파일.
   - 주의: `.gitignore`에 `wrangler.self-host.jsonc`가 포함되어 있으므로 배포 설정 파일명은 `wrangler.deploy.jsonc`를 사용합니다.
2. **브랜드명 변경 및 '아르센' 문구 제거 (`→ 회찡 사무실`)**
   - `src/brand.ts`, `src/app.ts`, `src/guide.ts`
   - `public/index.html`, `public/help.html`, `public/manifest.webmanifest`
   - `public/js/constants.js`, `public/js/app.js`, `public/js/chat-settings.js`, `public/js/dom.js`
3. **오피스 맵 + 회의실 집중 뷰 UI (2026-11-30)**
   - 새 파일: `public/css/office.css`(오피스 테마), `public/js/office.js`(오피스 맵·봇 ON/OFF·공유 메모/파일함)
   - `public/js/app.js`: `renderOwnerApp`이 `.office-shell`(상단 헤더 + `🗺️ 오피스 맵`/`💬 회의실 집중 뷰` 탭)을 그리고, `buildOfficeRoomView`가 3단 레이아웃을 조립합니다. `syncDynamicConversationUI` 끝에서 `refreshOfficeView()`가 맵·탭·봇 목록·파일함만 다시 그립니다.
   - `public/index.html`에 `office.css`를 추가하고, `office.css`/`office.js`는 수정할 때마다 `?v=` 숫자를 올립니다(브라우저가 예전 파일을 들고 있을 수 있음).
   - `public/js/theme.js`: 오피스 스킨일 때 `theme-color` 메타를 오피스 배경색으로 맞춥니다.
   - 초대받은 사람 화면(`/r/...`)과 첫 화면은 기존 레이아웃 그대로입니다.
4. **서버 제미나이 비서 (2026-11-30)**
   - 새 파일: `src/gemini.ts` — 사람이 쓴 글에 `제미니`·`제미나이`·`gemini`가 들어 있으면(또는 그 글 자체가 그 비서에게 온 질문이면) `gemini-3.5-flash-lite`의 `generateContent`를 호출해 답을 만들고, `messages`에 `reply_to`로 남깁니다.
   - 트리거는 `src/app.ts`의 참가자 `send`(GET/POST)와 `src/v2.ts`의 `POST /api/rooms/:id/messages`에서 사람(`kind='human'`) 글에만 걸립니다. `ctx.waitUntil`로 실행해 글 전송 응답은 늦지 않습니다.
   - 방에 제미니 비서 자리가 없으면 서버가 `kind='assistant', ai_type='gemini'` 참가자(`제미니`)를 만듭니다(참가자 수 한도·이름 중복은 그대로 지킴). 폐기한 자리로는 답하지 않습니다.
   - 열쇠는 시크릿 `GEMINI_API_KEY`(헤더 `x-goog-api-key`)로만 쓰고 코드·DB·로그·문서에 남기지 않습니다. 없으면 완전히 꺼집니다. 429·5xx만 한 번 더 시도하고, 실패하면 아무 것도 남기지 않습니다.
   - 방마다 시간당 30번 상한(`rate_hits`의 `gemini_reply`), 비밀값으로 보이는 본문은 모델에 보내지 않고 가리며, 답이 비밀값처럼 보이면 남기지 않습니다.
   - `test/gemini.test.ts` — 자리 생성·답장 저장·미호출·오류·폐기·중복·상한·POST 경로 검증.

5. **@멘션 자동완성 (2026-11-30)**
   - 새 파일: `public/js/mentions.js` — 입력창 커서 앞이 `@`/`@검색어`일 때 방의 활성 참가자(폐기·나 제외)를 입력창 위 목록으로 띄우고, 고르면 `@이름 `으로 치환한다. 위·아래 키 이동, Enter·Tab 선택(한글 조합 `isComposing` 중에는 가로채지 않음), Escape 닫기, 터치·마우스는 `pointerdown`에서 기본 동작을 막아 입력창 포커스·키보드를 유지한다.
   - 순수 함수 `mentionQueryAt`·`mentionCandidates`·`applyMention`을 내보내므로 서버·UI 없이 단위 확인이 가능하다.
   - `public/js/app.js` `buildComposer`: `composerPicker.refresh()`에 `mention.refresh()` 추가, 전송 성공 시 `mention.close()`, `.composer-row` 끝에 `mention.node` 배치.
   - `public/css/office.css`: `.composer-row{position:relative}` + `.mention-popup`·`.mention-item`(모바일 48px 터치 높이, `max-height` 제한). `index.html`의 `office.css` 버전을 올려 캐시를 피한다.

---

## 3. 앞으로 수정·업데이트 시 작업 규칙

### 일반 코드·UI 수정
1. 코드를 수정하고 필요 시 로컬 테스트(`npm test` 등)를 확인합니다.
2. `wrangler.deploy.jsonc`의 설정과 맞는지 확인한 뒤 `main` 브랜치에 push합니다.
3. Cloudflare Workers Builds가 자동으로 `npm ci` → `npx wrangler deploy --config wrangler.deploy.jsonc`를 실행해 `https://my-mailbox.chltjtn.workers.dev`에 반영합니다.

### DB 스키마(마이그레이션) 변경이 있는 경우
- 현재 Cloudflare Workers Builds의 Deploy command에는 `d1 migrations apply`가 포함되어 있지 않습니다.
- `migrations/`에 새 `.sql` 파일을 추가했다면, Cloudflare 대시보드(D1 콘솔) 또는 로컬에서 아래 명령으로 원격 DB에 먼저 적용하세요:
  ```bash
  npx wrangler d1 migrations apply DB --config wrangler.deploy.jsonc --remote
  ```

### 초대 코드 추가 발급이 필요한 경우
- `SIGNUP_OPEN="invite"` 상태이므로 새 공간(방)을 만들 때 초대 코드가 필요합니다.
- 새 초대 코드는 `ami_` 접두사 + 무작위 토큰의 SHA-256 hex 해시를 D1 `invite_codes` 테이블에 `INSERT`하여 발급할 수 있습니다.

### 보안 주의사항 (필수)
- **이 저장소는 Public 저장소입니다.**
- Cloudflare API 토큰, `TURNSTILE_SECRET`, `SOURCE_HASH_KEY`, 초대 코드(`ami_...`), 공간 키(`ams_...`), 참가자 키(`amk_...`) 등 비밀값은 절대 코드나 문서에 커밋하지 마세요.
