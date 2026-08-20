import { analyzeDomDeep } from '../analyzers/dom';
import { analyzeJavaScript } from '../analyzers/javascript';
import { analyzeJavaScriptAst } from '../analyzers/javascriptAst';
import { capturePerformance, createWebVitalsTracker } from '../analyzers/performance';
import { analyzeStorage } from '../analyzers/storage';
import { createFinding, mergeFindings } from '../core/findings';
import { crawlSameOrigin, previewSameOriginLinks } from '../crawler/sameOriginCrawler';
import { isRuntimeMessage } from '../messaging/validation';
import type { Finding } from '../types/finding';
import type { RuleSettings } from '../types/finding';
import { defaultRuleSettings } from '../core/settings';
import type { RuntimeResponse } from '../types/messages';

declare global {
  interface Window {
    __searchDevInstalled?: boolean;
  }
}

/** 백그라운드 메시지 검증 한도(5000건)를 넘지 않도록 화면 결과를 안전한 범위로 자릅니다. */
const maxFindingsPerScan = 3_000;

const runtimeFindings: Finding[] = [];
let crawlController: AbortController | undefined;
let stopVitals: (() => void) | undefined;

function errorFinding(event: ErrorEvent): Finding {
  return createFinding({
    ruleId: 'errors.runtime',
    title: 'JavaScript runtime error',
    description: event.message || 'An uncaught runtime error was observed.',
    whyItMatters:
      'Uncaught errors can interrupt application behavior and expose implementation details.',
    category: 'Errors',
    severity: 'High',
    confidence: 'Confirmed',
    url: location.href,
    origin: location.origin,
    sourceFile: event.filename || undefined,
    line: event.lineno || undefined,
    column: event.colno || undefined,
    evidence: {
      summary: event.message || 'Unknown runtime error',
      snippet: event.error instanceof Error ? event.error.stack?.slice(0, 600) : undefined,
    },
    recommendation:
      'Handle the failing path, validate assumptions, and avoid exposing detailed production stack traces.',
    references: ['https://developer.mozilla.org/en-US/docs/Web/API/Window/error_event'],
  });
}

/** 오류가 계속 발생하는 페이지에서 메모리가 무한히 늘지 않도록 보관량을 제한합니다. */
function rememberRuntimeFinding(finding: Finding): void {
  runtimeFindings.push(finding);
  if (runtimeFindings.length > 500) runtimeFindings.splice(0, runtimeFindings.length - 500);
}

function installRuntimeCapture(): void {
  window.addEventListener('error', (event) => rememberRuntimeFinding(errorFinding(event)));
  document.addEventListener(
    'error',
    (event) => {
      if (event.target instanceof Element)
        rememberRuntimeFinding(
          createFinding({
            ruleId: 'errors.resource',
            title: 'Resource loading error',
            description: 'A DOM resource failed to load.',
            whyItMatters: 'Missing scripts, styles, media, or images can break the experience.',
            category: 'Errors',
            severity: 'Medium',
            confidence: 'Confirmed',
            url: location.href,
            origin: location.origin,
            selector: event.target.id
              ? `#${CSS.escape(event.target.id)}`
              : event.target.tagName.toLowerCase(),
            evidence: { summary: `${event.target.tagName.toLowerCase()} emitted a load error` },
            recommendation: 'Verify the resource URL, response, CSP, and MIME type.',
            references: [],
          }),
        );
    },
    true,
  );
  window.addEventListener('unhandledrejection', (event) =>
    rememberRuntimeFinding(
      createFinding({
        ruleId: 'errors.unhandled-rejection',
        title: 'Unhandled promise rejection',
        description: 'A promise rejected without an observed handler.',
        whyItMatters: 'Unhandled asynchronous failures can leave the UI or state inconsistent.',
        category: 'Errors',
        severity: 'High',
        confidence: 'Confirmed',
        url: location.href,
        origin: location.origin,
        evidence: {
          summary:
            event.reason instanceof Error
              ? event.reason.message
              : String(event.reason).slice(0, 300),
          snippet: event.reason instanceof Error ? event.reason.stack?.slice(0, 600) : undefined,
        },
        recommendation:
          'Catch the rejection at the appropriate boundary and provide a recoverable error path.',
        references: [
          'https://developer.mozilla.org/en-US/docs/Web/API/Window/unhandledrejection_event',
        ],
      }),
    ),
  );
}

async function scanScripts(): Promise<Finding[]> {
  const findings: Finding[] = [];
  const scripts = [...document.scripts].slice(0, 25);
  for (const script of scripts) {
    let source = script.textContent ?? '';
    const file = script.src || `${location.href}#inline-script`;
    if (script.src && new URL(script.src).origin === location.origin) {
      try {
        const response = await fetch(script.src, {
          credentials: 'same-origin',
          cache: 'force-cache',
        });
        const length = Number(response.headers.get('content-length') ?? '0');
        if (response.ok && length < 1_000_000) source = (await response.text()).slice(0, 1_000_000);
      } catch {
        /* Network diagnostics already report unavailable scripts. */
      }
    }
    if (source) {
      findings.push(...analyzeJavaScript(source, file, location.href));
      findings.push(...(await analyzeScriptInWorker(source, file)));
    }
  }
  return findings;
}

let workerSource: Promise<string> | undefined;

async function analyzeScriptInWorker(source: string, file: string): Promise<Finding[]> {
  let objectUrl: string | undefined;
  let worker: Worker | undefined;
  const id = crypto.randomUUID();
  try {
    workerSource ??= fetch(chrome.runtime.getURL('assets/javascript-worker.js')).then(
      async (response) => {
        if (!response.ok) throw new Error(`Worker 파일을 읽지 못했습니다 (${response.status}).`);
        return response.text();
      },
    );
    const bundledSource = await workerSource;
    objectUrl = URL.createObjectURL(new Blob([bundledSource], { type: 'text/javascript' }));
    worker = new Worker(objectUrl);
    const result = await new Promise<Finding[] | undefined>((resolve) => {
      const timer = window.setTimeout(() => resolve(undefined), 2_000);
      worker?.addEventListener('message', (event: MessageEvent) => {
        const result = event.data as { id?: string; findings?: Finding[] };
        if (result.id !== id) return;
        window.clearTimeout(timer);
        resolve(result.findings ?? []);
      });
      worker?.postMessage({ id, source, file, pageUrl: location.href });
    });
    return result ?? analyzeAstFallback(source, file);
  } catch {
    // Worker를 사용할 수 없는 페이지에서는 작은 파일만 메인 스레드에서 분석합니다.
    workerSource = undefined;
    return analyzeAstFallback(source, file);
  } finally {
    worker?.terminate();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function analyzeAstFallback(source: string, file: string): Finding[] {
  return source.length <= 250_000 ? analyzeJavaScriptAst(source, file, location.href) : [];
}

async function ruleSettings(): Promise<RuleSettings> {
  const response = (await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' })) as RuntimeResponse;
  return response.ok && response.settings ? response.settings : defaultRuleSettings;
}

/** 중요도가 높은 항목이 잘리지 않도록 정렬한 뒤 상한을 적용합니다. */
function limitFindings(findings: Finding[], errors: string[]): Finding[] {
  if (findings.length <= maxFindingsPerScan) return findings;
  const order = ['Critical', 'High', 'Medium', 'Low', 'Info'];
  const sorted = [...findings].sort(
    (left, right) => order.indexOf(left.severity) - order.indexOf(right.severity),
  );
  errors.push(
    `발견 항목이 너무 많아 중요도가 높은 ${maxFindingsPerScan}건만 표시합니다 (전체 ${findings.length}건). 검사 범위를 좁히면 더 정확하게 확인할 수 있습니다.`,
  );
  return sorted.slice(0, maxFindingsPerScan);
}

async function runScan(): Promise<void> {
  const errors: string[] = [];
  let findings = [...runtimeFindings];
  const settings = await ruleSettings();
  let pagesScanned = 1;
  const safe = async (
    name: string,
    analyzer: () => Finding[] | Promise<Finding[]>,
  ): Promise<void> => {
    try {
      findings = mergeFindings(findings, await analyzer());
    } catch (error) {
      errors.push(
        `${name} 분석 실패: ${error instanceof Error ? error.message : '알 수 없는 오류'}`,
      );
    }
  };
  await safe('화면 구조', () => {
    const result = analyzeDomDeep(document, location.href, settings);
    pagesScanned += result.sameOriginFrames;
    errors.push(...result.warnings);
    return result.findings;
  });
  await safe('브라우저 저장소', () => [
    ...analyzeStorage(localStorage, 'localStorage', location.href),
    ...analyzeStorage(sessionStorage, 'sessionStorage', location.href),
  ]);
  await safe('자바스크립트', scanScripts);
  const limited = limitFindings(findings, errors);
  const response = (await chrome.runtime.sendMessage({
    type: 'CONTENT_RESULTS',
    url: location.href,
    findings: limited,
    metrics: {
      pagesScanned,
      httpRequests: 0,
      errors: limited.filter((f) => f.category === 'Errors').length,
      warnings: limited.filter((f) => f.severity !== 'Info').length,
      navigation: capturePerformance(),
    },
    analyzerErrors: errors.slice(0, 100).map((error) => error.slice(0, 1000)),
  })) as RuntimeResponse | undefined;
  // 결과가 거부되면 조용히 실패하지 않고 원인을 알립니다.
  if (response && !response.ok) throw new Error(response.error);
  startVitals();
}

async function runCrawl(url: string, maxPages: number, maxDepth: number): Promise<void> {
  crawlController?.abort();
  const controller = new AbortController();
  crawlController = controller;
  const result = await crawlSameOrigin(url, {
    maxPages,
    maxDepth,
    signal: controller.signal,
    settings: await ruleSettings(),
    maxFindings: maxFindingsPerScan,
  });
  const response = (await chrome.runtime.sendMessage({
    type: 'CRAWL_RESULTS',
    url,
    findings: result.findings.slice(0, maxFindingsPerScan),
    pagesScanned: result.pagesScanned,
    analyzerErrors: result.errors.slice(0, 100).map((error) => error.slice(0, 1000)),
  })) as RuntimeResponse | undefined;
  if (response && !response.ok) throw new Error(response.error);
}

function startVitals(): void {
  if (stopVitals) return;
  stopVitals = createWebVitalsTracker((snapshot, final) => {
    void chrome.runtime
      .sendMessage({
        type: 'PERFORMANCE_UPDATE',
        url: location.href,
        snapshot: {
          observedAt: Date.now(),
          visibility: document.visibilityState,
          final,
          fcp: snapshot.fcp,
          lcp: snapshot.lcp,
          cls: snapshot.cls,
          inp: snapshot.inp,
        },
      })
      .then((raw) => {
        // 진행 중인 검사가 없으면 측정을 멈춰 배터리와 서비스 워커 사용을 줄입니다.
        const response = raw as RuntimeResponse | undefined;
        if (response?.ok && response.tracking === false) {
          stopVitals?.();
          stopVitals = undefined;
        }
      })
      .catch(() => {
        stopVitals?.();
        stopVitals = undefined;
      });
  });
}

function highlight(selector: string): RuntimeResponse {
  let target: HTMLElement | null;
  try {
    target = document.querySelector(selector) as HTMLElement | null;
  } catch {
    return { ok: false, error: '화면 요소 위치 정보를 해석할 수 없습니다.' };
  }
  if (!target) return { ok: false, error: '해당 화면 요소가 더 이상 존재하지 않습니다.' };
  const previous = target.style.outline;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.style.outline = '3px solid #ffb020';
  setTimeout(() => {
    target.style.outline = previous;
  }, 2000);
  return { ok: true, message: '화면에서 해당 요소를 표시했습니다.' };
}

function install(): void {
  installRuntimeCapture();
  startVitals();

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isRuntimeMessage(message)) return false;
    if (message.type === 'START_SCAN') {
      void runScan()
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : '화면 검사에 실패했습니다.',
          }),
        );
      return true;
    }
    if (message.type === 'START_CRAWL') {
      void runCrawl(message.url, message.maxPages, message.maxDepth)
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : '사이트 내부 탐색에 실패했습니다.',
          }),
        );
      return true;
    }
    if (message.type === 'PREVIEW_CRAWL') {
      try {
        sendResponse({
          ok: true,
          crawlPreview: previewSameOriginLinks(document, message.url, message.maxPages),
        });
      } catch {
        sendResponse({ ok: false, error: '현재 화면에서 링크 목록을 읽지 못했습니다.' });
      }
      return false;
    }
    if (message.type === 'STOP_SCAN') {
      crawlController?.abort();
      stopVitals?.();
      stopVitals = undefined;
      sendResponse({ ok: true });
      return false;
    }
    if (message.type === 'HIGHLIGHT_ELEMENT') {
      sendResponse(highlight(message.selector));
      return false;
    }
    return false;
  });

  let navigationTimer: number | undefined;
  let lastUrl = location.href;
  const notifyNavigation = (): void => {
    // 주소가 실제로 바뀐 경우에만 알립니다. 그렇지 않으면 DOM이 자주 바뀌는 화면에서 계속 메시지가 발생합니다.
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    window.clearTimeout(navigationTimer);
    navigationTimer = window.setTimeout(() => {
      void chrome.runtime.sendMessage({ type: 'SPA_NAVIGATION', url: location.href });
    }, 500);
  };
  const observer = new MutationObserver(notifyNavigation);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', notifyNavigation);
  window.addEventListener('hashchange', notifyNavigation);
}

/**
 * 이 파일은 chrome.scripting으로 다시 주입될 수 있습니다. 두 번 실행되면 메시지 응답이 중복되고
 * 관찰자와 타이머가 두 벌 생겨 페이지가 느려지므로, 최초 1회만 초기화합니다.
 */
if (!window.__searchDevInstalled) {
  window.__searchDevInstalled = true;
  install();
}
