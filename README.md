# SearchDev

SearchDev is a local-first Chrome DevTools extension for diagnosing browser-observable defects on websites you own or are explicitly authorized to test. It combines runtime, network, DOM, accessibility, client-security, storage, cookie-metadata, and performance observations in one reviewable finding model.

SearchDev is a defensive assistant, not an exploit scanner. A sink such as `innerHTML` is reported as a **Potential dangerous JavaScript sink** unless control of the input and a real data flow can be established without attacking the target.

## Features

- Toolbar popup with current origin, permission state, Quick Scan, and Stop
- DevTools `SearchDev` panel with Overview, Findings, Errors, Network, and Performance views
- Reload & Scan recording through `chrome.devtools.network`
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
- State recovery from `chrome.storage.session` after a service-worker restart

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

1. Navigate to a site you own or have permission to test.
2. Click SearchDev and choose **Allow this site**. SearchDev requests only that origin at runtime.
3. Click **Quick Scan** for current DOM, runtime, storage, JavaScript, and performance observations.
4. Open Chrome DevTools and select **SearchDev** for full results.
5. Choose **Reload & Scan** to confirm a reload and record network traffic from navigation start.
6. Optionally choose **Enable Cookie Audit**. This requests the Chrome `cookies` permission separately; values are never retained.
7. Optionally choose **Active Crawl…**, review the exact scope, and confirm. Use **Stop** at any time.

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

The standard manifest deliberately omits `debugger`, broad mandatory host access, downloads, and externally connected messaging.

## Security and privacy model

- Processing is local. There is no backend, telemetry, analytics, or AI provider.
- SearchDev does not inject payloads, mutate data, bypass authentication, brute-force, or generate POST/PUT/PATCH/DELETE requests.
- The crawler follows only parsed anchors on the authorized origin using GET. It excludes destructive terms using URL and element context. A poorly designed site can still make a GET change state, so active crawling is always separately confirmed.
- Request/response bodies, Authorization, Cookie headers, browser credential values, and complete DOM snapshots are not stored.
- React's escaped rendering is used throughout; no `dangerouslySetInnerHTML` is used by extension UI.
- Runtime messages are allowlisted and structurally validated. Content results are associated with the sender tab rather than trusting a supplied tab ID.
- Findings distinguish Confirmed, Likely, and Potential. These describe evidence strength, not business impact.

## Tests

```bash
npm test              # deterministic Vitest suite
npm run test:e2e      # local fixture in Playwright (requires installed Chromium)
npm run typecheck
npm run lint
npm run build
```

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
tests/                unit tests, Playwright fixture, demo server
docs/                 security and rule-authoring notes
```

## Known limitations

SearchDev can observe DOM, client JavaScript patterns, DevTools network metadata, HTTP headers, browser storage, runtime failures, and browser performance APIs.

It has limited ability to establish CORS exploitability, authentication/authorization flaws, server misconfiguration, or business-logic defects. It cannot inspect server source, databases, server filesystems, private networks, cross-origin iframe DOM, encrypted HttpOnly cookie values, or traffic that occurred before DevTools recording. Static JavaScript analysis is deliberately lightweight and does not claim full interprocedural taint tracking. Browser APIs may expose partial LCP/INP data when recording begins late.

A scan with no findings is not proof of security or compliance. Confirmed means the browser observation is confirmed (for example, an HTTP 500), not that an exploitable vulnerability is confirmed.

## Implemented advanced improvements

- IndexedDB-backed capture recovery with a virtualized network grid for sessions up to 50,000 records
- A separate optional `build:advanced` manifest that contains `chrome.debugger`; the standard build remains least-privilege
- Acorn AST analysis in a Web Worker with DOMPurify, Angular, Trusted Types, and encoding sanitizer models
- Same-origin iframe aggregation and open shadow-root traversal with configurable node, depth, count, and time budgets
- Configurable network/DOM thresholds, rule suppressions, baselines, and SARIF 2.1.0 export
- Redirect-chain inspection and lifecycle snapshots for LCP, CLS, and INP
- Korean-first popup and DevTools UI, plain-language finding explanations, glossary tooltips, and compact important notices

The advanced build is for local, explicitly authorized diagnostics only. It is packaged separately so the standard extension never requests the powerful `debugger` permission.

## Safe deployment packages

`npm run package` and `npm run package:advanced` rebuild the extension, validate an explicit `dist` allowlist, reject symlinks and sensitive file types, and ZIP only the validated extension output. Repository metadata, `node_modules`, private keys, certificates, environment files, source maps, and unrelated build outputs are never copied into the archive. Do not ZIP the repository root for deployment.

Pushes and pull requests run locked dependency installation, TypeScript, ESLint, unit tests, the standard build, the Advanced build, and safe-package verification through GitHub Actions.
