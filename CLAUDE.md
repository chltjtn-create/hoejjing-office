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
