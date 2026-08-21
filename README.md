# SearchDev

SearchDev is a local-first Chrome DevTools extension for diagnosing browser-observable defects on websites you own or are explicitly authorized to test. It combines runtime, network, DOM, accessibility, client-security, storage, cookie-metadata, and performance observations in one reviewable finding model.

SearchDev is a defensive assistant, not an exploit scanner. A sink such as `innerHTML` is reported as a **Potential dangerous JavaScript sink** unless control of the input and a real data flow can be established without attacking the target.

The extension interface is Korean. The [빠른 시작 (한국어)](#빠른-시작-한국어) section below matches the buttons you actually see on screen.

## 빠른 시작 (한국어)

SearchDev는 **내가 소유했거나 검사 허가를 받은 사이트**만 진단하는 도구입니다. 모든 처리는 내 컴퓨터에서만 이루어지고, 외부로 자료를 보내지 않습니다.

### 설치

1. 터미널에서 `npm install` 후 `npm run build`를 실행합니다.
2. 크롬 주소창에 `chrome://extensions`를 입력합니다.
3. 오른쪽 위 **개발자 모드**를 켭니다.
4. **압축해제된 확장 프로그램을 로드합니다**를 누르고, 저장소가 아니라 새로 만들어진 **`dist` 폴더**를 선택합니다.
5. 도구 모음에서 SearchDev를 고정해 두면 편합니다.

### 사용 순서

팝업 위쪽의 **1 사이트 허용 → 2 검사 실행 → 3 결과 확인** 표시가 지금 어느 단계인지 알려 줍니다.

1. 검사할 사이트를 엽니다.
2. 도구 모음의 SearchDev 아이콘을 누르고 **이 사이트 허용**을 선택합니다. 지금 열려 있는 사이트 주소 하나에만 권한을 요청합니다.
3. **검사 시작**을 누릅니다. 요약 결과가 팝업에 바로 표시됩니다.
4. **결과 자세히 보기**를 누르면 문제를 쉬운 말로 풀어 쓴 결과 화면이 열립니다.
5. 통신 기록까지 보려면 `F12`로 개발자 도구를 열고 **SearchDev** 탭을 선택합니다.

### 쉬운 보기와 개발자 보기

모든 화면 오른쪽 위에서 두 가지 보기 방식을 바꿀 수 있고, 선택은 다음에 열 때도 유지됩니다.

- **쉬운 보기**: 쉬운 한국어 설명, 우선 조치 위주. 규칙 ID·선택자 같은 기술 정보는 접혀 있습니다.
- **개발자 보기**: 규칙 ID, 지문, 주소, 선택자, 소스 위치, 원시 근거, 응답 헤더까지 함께 표시합니다.

이 설정은 **검사 프리셋(빠른/표준/정밀)** 과 다릅니다. 프리셋은 "무엇을 얼마나 검사할지", 보기 방식은 "결과를 어떻게 보여 줄지"를 정하며 서로 영향을 주지 않습니다.

### 검사 기록과 비교

검사를 마칠 때마다 **요약만** 이 브라우저에 저장됩니다. 개발자 도구 패널의 **검사 기록** 화면에서 확인합니다.

- **저장되는 것**: 검사 시각, 점수와 등급, 중요도·분야별 건수, 확인한 화면 수, 요청 수, 발견 사항 **지문**과 **문제 열쇠**(둘 다 되돌릴 수 없는 8자리 해시), 이미 가려진 대상 주소
- **저장되지 않는 것**: 발견 사항 본문과 근거, 코드 조각, 통신 기록, 요청·응답 헤더, 쿠키 값, 저장소 값
- **보관 한도**: 사이트당 최근 20회 · 전체 200회 · 최대 30일. 넘으면 오래된 기록부터 자동으로 지워집니다
- **삭제**: 검사 기록 화면에서 이 사이트만 또는 전체를 즉시 삭제할 수 있습니다. 확장 프로그램을 삭제해도 함께 사라집니다
- **외부 전송 없음**, 저장에 실패해도 검사 자체는 그대로 진행됩니다

기록이 두 번 이상 쌓이면 지금 결과와 비교해 다섯 가지로 나눠 보여 줍니다.

| 구분                 | 뜻                                                       |
| -------------------- | -------------------------------------------------------- |
| **새로 생긴 문제**   | 그 화면에 같은 규칙의 문제가 아예 없다가 새로 나타남     |
| **사라진 문제**      | 그 화면에서 같은 규칙의 문제가 전부 없어짐               |
| **그대로인 문제**    | 위치와 근거까지 완전히 동일                              |
| **위치가 바뀐 문제** | 같은 화면의 같은 문제인데 요소 위치나 근거 문구만 달라짐 |
| **다시 나타난 문제** | 과거에 한 번 사라졌다가 지금 다시 발견됨                 |

비교는 두 단계로 합니다. 먼저 **지문**(규칙·주소·선택자·줄 번호·근거를 모두 합친 해시)이 같으면 "그대로"입니다. 지문이 달라도 **문제 열쇠**(규칙 묶음 + 페이지 경로만 사용하는 더 느슨한 해시)가 같으면 "위치가 바뀐 문제"로 봅니다. 이 때문에 화면 마크업을 손봤을 뿐인데 같은 문제가 "새 문제 + 사라진 문제"로 갈라져 마치 진전이 있는 것처럼 보이는 일이 없습니다. 질의 문자열(`?page=2`)은 무시하므로 목록 페이지도 한 화면으로 묶입니다.

"다시 나타난 문제"는 원인이 완전히 해결되지 않았을 가능성이 높아 우선 확인 대상입니다.

### 필터 프리셋

발견 사항 화면에서 자주 쓰는 검색어와 필터 조합을 이름 붙여 저장할 수 있습니다. 저장되는 것은 "어떻게 걸러 볼지"뿐이며 검사 결과는 담기지 않습니다. 최대 20개까지 저장되고, 같은 이름으로 저장하면 덮어쓸지 먼저 확인합니다.

### 키보드 단축키

개발자 도구 패널에서 `?`를 누르면 아래 목록을 언제든 볼 수 있습니다.

| 키        | 동작                                                       |
| --------- | ---------------------------------------------------------- |
| `1`–`7`   | 화면 이동 (요약 · 발견 · 오류 · 통신 · 속도 · 기록 · 설정) |
| `/`       | 발견 사항 검색으로 이동                                    |
| `j` / `k` | 다음 · 이전 발견 사항                                      |
| `r`       | 검사 다시 실행                                             |
| `Esc`     | 열려 있는 상세 패널이나 대화 상자 닫기                     |
| `?`       | 단축키 도움말                                              |

### 개발자 도구 패널의 버튼

| 버튼                       | 하는 일                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------- |
| **표준 검사**(프리셋 이름) | 지금 화면의 구조·오류·저장소·스크립트·속도를 확인합니다                             |
| **새로고침 후 검사**       | 확인 후 페이지를 새로 불러오면서 처음부터 통신 기록을 모읍니다                      |
| **사이트 내부 탐색**       | 방문할 주소 목록을 먼저 보여 주고, 확인을 눌러야 같은 사이트 안만 읽기로 둘러봅니다 |
| **쿠키 보안 설정 검사**    | 별도 동의 후 쿠키의 보안 옵션만 확인합니다. 쿠키 값은 저장하지 않습니다             |
| **중지**                   | 진행 중인 검사와 탐색을 즉시 멈춥니다                                               |
| **보고서 저장…**           | HTML·마크다운·JSON·SARIF 형식으로 결과를 내려받습니다                               |

### 결과를 읽는 법

- **사이트 건강 점수**: 발견한 문제의 심각도와 근거 강도를 합친 참고 점수입니다. 공식 보안 인증 점수가 아닙니다. 점수 아래에 **무엇 때문에 몇 점이 깎였는지**가 함께 표시되므로, 위쪽 항목부터 해결하면 점수가 가장 크게 올라갑니다.
- **중요도**(치명적 / 높음 / 보통 / 낮음 / 안내): 영향의 크기입니다.
- **확인 정도**(확인됨 / 가능성 높음 / 검토 필요): 근거의 확실성입니다. SearchDev는 공격을 시도하지 않으므로, "검토 필요"는 "취약하다"는 뜻이 아니라 "사람이 확인해야 한다"는 뜻입니다.
- 각 항목을 펼치면 **무엇이 문제인지 / 왜 확인해야 하는지 / 고치면 무엇이 좋아지는지 / 개발자에게 요청할 내용**이 순서대로 나옵니다. **쉬운 설명 복사**는 이 문장만, **기술 정보 복사**는 규칙 ID·위치·근거를 담아 각각 다른 사람에게 전달할 수 있습니다.
- 각 항목에 **확인 전 / 확인함 / 해결함** 상태를 표시해 두면 다시 검사해도 유지되고, 상태별로 걸러 볼 수 있습니다.
- 같은 문제가 한 화면에서 20건을 넘으면 상위 20건만 개별로 보여 주고, 나머지는 전체 건수를 알려 주는 요약 항목 한 건으로 묶습니다.

### 사이트 건강 점수 계산 방식

같은 문제가 100번 나와도 고쳐야 할 일은 하나이므로, 점수는 **개별 항목 수가 아니라 규칙 묶음 단위**로 계산합니다.

1. 같은 규칙(그리고 `headers.missing.*`처럼 한 번의 설정으로 함께 해결되는 규칙군)을 하나로 묶습니다.
2. 묶음마다 `중요도 가중치 × 확인 정도 가중치 × 건수 배수`를 구합니다.
   - 중요도: 치명적 40 · 높음 20 · 보통 8 · 낮음 2.5 · **안내 0**
   - 확인 정도: 확인됨 1.0 · 가능성 높음 0.7 · **검토 필요 0.35**
   - 건수 배수: 1건 1.00배 · 10건 1.50배 · 100건 이상 2.00배 (완만하게 증가)
3. 모든 묶음의 합계를 `100 × (1 − e^(−합계/100))` 으로 환산해 감점합니다.

이 방식 덕분에

- **문제가 많은 사이트끼리도 점수가 구분됩니다.** 감점이 한 번에 100점으로 몰리지 않습니다.
- **하나라도 고치면 점수가 반드시 올라갑니다.** 상한에 걸려 변화가 보이지 않는 구간이 없습니다.
- **관찰만 한 항목이 점수를 무너뜨리지 않습니다.** "검토 필요"·"안내" 항목만 수백 건 있는 사이트는 90점대를 유지합니다.

| 사이트 상태                        | 점수   | 등급      |
| ---------------------------------- | ------ | --------- |
| 문제가 거의 없음                   | 95~100 | 양호      |
| 보안 헤더 몇 개와 접근성 소수 항목 | 85~90  | 주의      |
| 오류·느린 요청·접근성 문제가 섞임  | 45~65  | 개선 필요 |
| 실행 오류와 전송 보안 문제가 다수  | 10~35  | 위험      |

### 자주 겪는 상황

| 화면에 나오는 안내                        | 원인과 해결 방법                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| 이 화면은 검사할 수 없습니다              | `chrome://`, 확장 프로그램 페이지, 새 탭 화면은 브라우저 정책상 검사할 수 없습니다  |
| 현재 사이트 접근 허용이 필요합니다        | 팝업이나 패널에서 **이 사이트 허용**을 먼저 누르세요                                |
| 현재 페이지와 연결하지 못했습니다         | 페이지를 새로고침한 뒤 다시 시도하세요. 페이지가 아직 로딩 중이면 연결되지 않습니다 |
| 화면 구조 확인이 시간 한도에 도달했습니다 | 화면이 매우 큽니다. **검사 설정 → 정밀 검사**를 고르면 더 넓게 확인합니다           |
| 발견 항목이 너무 많아 …건만 표시합니다    | 중요도가 높은 항목부터 표시합니다. 문제를 줄여 가며 다시 검사하세요                 |
| 통신 기록이 비어 있습니다                 | 개발자 도구를 연 상태에서 **새로고침 후 검사**를 실행해야 통신이 기록됩니다         |
| 최근 기록만 메모리에 남아 있습니다        | 통신이 매우 많은 사이트입니다. 전체 목록이 필요하면 **보고서 저장**을 사용하세요    |
| 목록에 아무것도 없습니다                  | 필터가 걸려 있을 수 있습니다. **필터 초기화**를 누르거나 활성 필터 칩을 지우세요    |

## Features

- Simple/developer view modes stored separately from scan settings, so one product serves both audiences
- Toolbar popup with a three-step first-run guide, current origin, permission state, preset selection, scan, stop, and a link to the plain-language results page
- DevTools `SearchDev` panel with Overview, Findings, Errors, Network, Performance, History, and Settings views, a responsive toolbar that collapses into overflow menus, and keyboard shortcuts
- Faceted finding filters with per-option counts, active-filter chips, rule/URL grouping, prev-next navigation in the detail drawer, and open/acknowledged/resolved status tracking
- Network view with URL search, status/method/kind/cache filters, sortable columns, human-readable sizes and durations, and a detail panel limited to already-redacted metadata
- Core Web Vitals rated against the published web.dev thresholds, with a plain-language explanation of every metric and of why a value may be missing
- Printable results page (`인쇄 · PDF`) that expands every finding before printing
- Named filter presets for frequently used search and filter combinations
- Bounded local scan history (summary only, 20 per origin, 200 total, 30 days) with new / resolved / unchanged / moved / recurring comparison and one-click deletion. Matching falls back from the exact fingerprint to a coarser rule-family-plus-page key, so editing markup does not make an unfixed problem look resolved
- Reload-and-scan recording through `chrome.devtools.network`
- Runtime `error`, resource error, and `unhandledrejection` capture with deduplication
- DOM/accessibility checks: duplicate IDs, image alt, controls and labels, iframe title/sandbox, empty and JavaScript links, heading order, inline handlers, large/deep DOM, insecure form actions
- External script/style origin and SRI observations
- Static JavaScript candidate analysis for browser sources, dangerous sinks, wildcard `postMessage`, and source-map references
- HTTP failures, redirects, slow/large/duplicate requests, mixed content, MIME, security headers, weak CSP, and potential CORS policy observations
- Navigation Timing, FCP, LCP, CLS, and INP when the browser exposes them
- Sensitive-name heuristics for Web Storage with redacted previews
- Optional cookie metadata audit; cookie values and unmasked names are never retained
- Element highlight for live DOM findings
- JSON, Markdown, and standalone HTML reports with URL/header redaction
- Explicit same-origin crawler: GET only, depth 2, maximum 30 pages, concurrency 1, two requests/second, immediate Stop, and conservative state-changing URL/context exclusions
- Per-rule finding caps with an aggregate summary, so a page with hundreds of identical defects stays readable and never exceeds the runtime message limit
- State recovery from `chrome.storage.session` and IndexedDB after a service-worker restart, scoped to tabs that are still open on the same origin

## Architecture

```text
Popup / DevTools Panel
          │ validated discriminated-union messages
          ▼
MV3 service worker ─── session scan state + finding deduplication
     │        ▲
     │        └── DevTools HAR metadata (bodies are never requested)
     ▼
On-demand content runtime
     ├── DOM / accessibility analyzer
     ├── runtime error capture
     ├── Web Storage analyzer
     ├── bounded JavaScript candidate analyzer
     ├── performance snapshot
     └── opt-in same-origin crawler
```

Analysis code lives outside React. `src/core/rules` provides a typed plugin contract and an error-isolating rule engine; analyzers emit the common `Finding` model. One analyzer failure is reported in scan state and does not terminate other analyzers.

Network request and response bodies are not collected. DevTools headers are redacted before leaving the DevTools page. Reports redact sensitive query parameters again before export.

## Install for development

Requirements: a current Node.js release and Google Chrome 116 or later.

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
npm run build:advanced # 선택형 로컬 고급 빌드(debugger 권한 포함)
npm run package        # artifacts/에 일반 배포용 안전 ZIP 생성
npm run package:advanced # artifacts/에 고급 로컬 빌드 ZIP 생성
```

## Load in Chrome

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked**.
5. Select the generated `dist` directory (not the repository root).
6. Pin SearchDev if desired.

After rebuilding, use the extension card's Reload button on `chrome://extensions` and reopen DevTools.

## Use

On-screen labels are Korean; the English name of each control is given in parentheses.

1. Navigate to a site you own or have permission to test.
2. Click SearchDev and choose **이 사이트 허용** (Allow this site). SearchDev requests only that origin at runtime.
3. Click **검사 시작** (Start scan) for current DOM, runtime, storage, JavaScript, and performance observations.
4. Open Chrome DevTools and select **SearchDev** for full results, or use **결과 자세히 보기** (Open results) for the plain-language page.
5. Choose **새로고침 후 검사** (Reload and scan) to confirm a reload and record network traffic from navigation start.
6. Optionally choose **쿠키 보안 설정 검사** (Cookie audit). This requests the Chrome `cookies` permission separately; values are never retained.
7. Optionally choose **사이트 내부 탐색** (Same-origin crawl), review the exact scope, and confirm. Use **중지** (Stop) at any time.

### Scan states

- `Recording`: a new scan state is collecting events.
- `Reloading`: navigation was explicitly confirmed and initiated.
- `Analyzing`: content or crawler analyzers are running.
- `Completed`: the current analyzer pass completed; DevTools may continue to add network observations.
- `Stopped`: collection and any active crawl have been stopped.

## Permissions

| Permission                           | Purpose                                                            |
| ------------------------------------ | ------------------------------------------------------------------ |
| `activeTab`                          | Read the tab selected by the user                                  |
| `scripting`                          | Inject the passive analyzer after explicit site authorization      |
| `storage`                            | Store preferences and recover transient state in session storage   |
| optional `http://*/*`, `https://*/*` | Grant only the origin the user chose                               |
| optional `cookies`                   | Inspect flags and scope metadata only after a separate user action |

The standard manifest deliberately omits `debugger`, broad mandatory host access, `tabs`, downloads, and externally connected messaging. The only web-accessible resource is the JavaScript AST analyzer worker, and it is published with `use_dynamic_url` so visited sites cannot use a stable extension resource URL to fingerprint the installation.

## Security and privacy model

- Processing is local. There is no backend, telemetry, analytics, or AI provider.
- SearchDev does not inject payloads, mutate data, bypass authentication, brute-force, or generate POST/PUT/PATCH/DELETE requests.
- The crawler follows only parsed anchors on the authorized origin using GET. It excludes destructive terms using URL and element context. A poorly designed site can still make a GET change state, so active crawling is always separately confirmed.
- Request/response bodies, Authorization, Cookie headers, browser credential values, and complete DOM snapshots are not stored.
- React's escaped rendering is used throughout; no `dangerouslySetInnerHTML` is used by extension UI.
- Runtime messages are allowlisted and structurally validated. Content results are associated with the sender tab rather than trusting a supplied tab ID.
- Findings distinguish Confirmed, Likely, and Potential. These describe evidence strength, not business impact.
- Scan history stores only aggregate counts, the score, and irreversible fingerprints. A test asserts that no header, body, cookie, or snippet field can reach the history store, and history writes are wrapped so a storage failure can never interrupt a scan.
- The health score is computed per rule family, not per finding, with a logarithmic volume factor and an exponential aggregate transform, so it degrades gradually instead of saturating at zero. Informational findings carry no weight. Every score is reported together with the rule families that caused it.

## Tests

```bash
npm test              # deterministic Vitest suite (analyzers, crawler, reports, regressions)
npm run test:e2e      # local fixture in Playwright (requires installed Chromium)
npm run test:extension # loads dist/ in Chromium and verifies the MV3 surfaces
npm run typecheck
npm run lint
npm run build
```

`npm run test:extension` loads the built extension in Chromium and verifies that the service worker starts, the popup and results pages render, and the AST analyzer worker is still readable from an ordinary page origin through its dynamic URL.

`npm run test:e2e` runs the local fixture check plus an accessibility and responsive suite against `preview.html`: accessible names on every interactive element, WCAG 2.2 AA text contrast in both light and dark themes, keyboard-only navigation, focus trapping and restoration in the drawer and dialogs, heading order, and the absence of horizontal page scroll at 320 / 480 / 768 / 1280 px. The rules are implemented directly rather than pulling in an auditing dependency.

Contrast is sampled without a cap, in a tall viewport so nothing below the fold is missed, and separately for surfaces that only exist once opened — the finding drawer with its technical block expanded, dialogs, the network detail panel, the settings and history views with every `details` expanded, and the results page with every finding expanded.

`npm run dev` serves `preview.html`, a standalone harness that renders the popup, DevTools panel, or results page against fixture data without loading the extension. A selector in the bottom-right corner switches between surfaces and between scenarios — typical results, 2,000 findings with 5,000 requests, Critical/High only, no findings, scanning, failed, baseline comparison, permission missing, unsupported page, and before-scan. Use it to check layout at 320 / 480 / 768 / 1280 px.

The local fixture deliberately contains a rejected promise, broken image, duplicate ID, missing labels/alt text, an unsafe sink candidate, HTTP 404/500 endpoints, and a slow endpoint. It does not interact with an external site.

## Project structure

```text
src/background/       MV3 state and permission orchestration
src/content/          on-demand in-page runtime
src/devtools/         panel registration and HAR observation
src/popup/            toolbar action UI
src/panel/            DevTools UI
src/analyzers/        deterministic domain analyzers
src/core/rules/       typed plugin contract and error boundary
src/crawler/          bounded same-origin crawler
src/messaging/        runtime schema guards
src/reporting/        redacted report exporters
src/types/            common Finding, scan, and message types
src/utils/            fingerprinting, URL scope, and redaction
tests/                unit, component, regression, and accessibility tests plus the extension smoke test
docs/                 security and rule-authoring notes
```

## Known limitations

SearchDev can observe DOM, client JavaScript patterns, DevTools network metadata, HTTP headers, browser storage, runtime failures, and browser performance APIs.

It has limited ability to establish CORS exploitability, authentication/authorization flaws, server misconfiguration, or business-logic defects. It cannot inspect server source, databases, server filesystems, private networks, cross-origin iframe DOM, encrypted HttpOnly cookie values, or traffic that occurred before DevTools recording. Static JavaScript analysis is deliberately lightweight and does not claim full interprocedural taint tracking. Browser APIs may expose partial LCP/INP data when recording begins late.

A scan with no findings is not proof of security or compliance. Confirmed means the browser observation is confirmed (for example, an HTTP 500), not that an exploitable vulnerability is confirmed.

## Implemented advanced improvements

- IndexedDB-backed capture recovery with a virtualized network grid; up to 50,000 records are kept in memory, the most recent 1,000 are streamed to the UI, and the most recent 5,000 survive a service-worker restart
- A separate optional `build:advanced` manifest that contains `chrome.debugger`; the standard build remains least-privilege
- Acorn AST analysis in a Web Worker with DOMPurify, Angular, Trusted Types, and encoding sanitizer models
- Same-origin iframe aggregation and open shadow-root traversal with configurable node, depth, count, and time budgets
- Configurable network/DOM thresholds, rule suppressions, baselines, and SARIF 2.1.0 export
- Redirect-chain inspection and lifecycle snapshots for LCP, CLS, and INP
- Korean-first popup and DevTools UI, plain-language finding explanations, glossary tooltips, and compact important notices
- A shared design-token system with light/dark themes (system, DevTools, or manual), WCAG-oriented focus handling, focus-trapped dialogs and drawers, and `prefers-reduced-motion` support

The advanced build is for local, explicitly authorized diagnostics only. It is packaged separately so the standard extension never requests the powerful `debugger` permission.

## Safe deployment packages

`npm run package` and `npm run package:advanced` rebuild the extension, validate an explicit `dist` allowlist, reject symlinks and sensitive file types, and ZIP only the validated extension output. Repository metadata, `node_modules`, private keys, certificates, environment files, source maps, and unrelated build outputs are never copied into the archive. Do not ZIP the repository root for deployment.

Pushes and pull requests run locked dependency installation, TypeScript, ESLint, unit tests, the standard build, the Advanced build, and safe-package verification through GitHub Actions.
