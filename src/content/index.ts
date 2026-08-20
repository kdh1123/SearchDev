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

const runtimeFindings: Finding[] = [];
let crawlController: AbortController | undefined;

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

function installRuntimeCapture(): void {
  if (window.__searchDevInstalled) return;
  window.__searchDevInstalled = true;
  window.addEventListener('error', (event) => runtimeFindings.push(errorFinding(event)));
  document.addEventListener(
    'error',
    (event) => {
      if (event.target instanceof Element)
        runtimeFindings.push(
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
    runtimeFindings.push(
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
  await chrome.runtime.sendMessage({
    type: 'CONTENT_RESULTS',
    url: location.href,
    findings,
    metrics: {
      pagesScanned,
      httpRequests: 0,
      errors: findings.filter((f) => f.category === 'Errors').length,
      warnings: findings.filter((f) => f.severity !== 'Info').length,
      navigation: capturePerformance(),
    },
    analyzerErrors: errors,
  });
}

installRuntimeCapture();
createWebVitalsTracker((snapshot, final) => {
  void chrome.runtime.sendMessage({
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
  });
});
chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!isRuntimeMessage(message)) return false;
  if (message.type === 'START_SCAN')
    void runScan()
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : '화면 검사에 실패했습니다.',
        }),
      );
  if (message.type === 'START_CRAWL') {
    crawlController?.abort();
    crawlController = new AbortController();
    void crawlSameOrigin(message.url, {
      maxPages: message.maxPages,
      maxDepth: message.maxDepth,
      signal: crawlController.signal,
    })
      .then((result) =>
        chrome.runtime.sendMessage({
          type: 'CRAWL_RESULTS',
          url: message.url,
          findings: result.findings,
          pagesScanned: result.pagesScanned,
          analyzerErrors: result.errors,
        }),
      )
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : '사이트 내부 탐색에 실패했습니다.',
        }),
      );
  }
  if (message.type === 'PREVIEW_CRAWL') {
    sendResponse({
      ok: true,
      crawlPreview: previewSameOriginLinks(document, message.url, message.maxPages),
    });
  }
  if (message.type === 'STOP_SCAN') {
    crawlController?.abort();
    sendResponse({ ok: true });
  }
  if (message.type === 'HIGHLIGHT_ELEMENT') {
    const element = document.querySelector(message.selector) as HTMLElement | null;
    if (!element) {
      sendResponse({ ok: false, error: '해당 화면 요소가 더 이상 존재하지 않습니다.' });
      return false;
    }
    const previous = element.style.outline;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element.style.outline = '3px solid #ffb020';
    setTimeout(() => {
      element.style.outline = previous;
    }, 2000);
    sendResponse({ ok: true, message: '화면에서 해당 요소를 표시했습니다.' });
  }
  return message.type === 'START_SCAN' || message.type === 'START_CRAWL';
});

let navigationTimer: number | undefined;
const notifyNavigation = (): void => {
  window.clearTimeout(navigationTimer);
  navigationTimer = window.setTimeout(() => {
    void chrome.runtime.sendMessage({ type: 'SPA_NAVIGATION', url: location.href });
  }, 500);
};
const observer = new MutationObserver(notifyNavigation);
observer.observe(document.documentElement, { childList: true, subtree: true });
window.addEventListener('popstate', notifyNavigation);
