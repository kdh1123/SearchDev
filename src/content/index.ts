import { analyzeDom } from '../analyzers/dom';
import { analyzeJavaScript } from '../analyzers/javascript';
import { capturePerformance } from '../analyzers/performance';
import { analyzeStorage } from '../analyzers/storage';
import { createFinding, mergeFindings } from '../core/findings';
import { crawlSameOrigin } from '../crawler/sameOriginCrawler';
import { isRuntimeMessage } from '../messaging/validation';
import type { Finding } from '../types/finding';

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
    if (source) findings.push(...analyzeJavaScript(source, file, location.href));
  }
  return findings;
}

async function runScan(): Promise<void> {
  const errors: string[] = [];
  let findings = [...runtimeFindings];
  const safe = async (
    name: string,
    analyzer: () => Finding[] | Promise<Finding[]>,
  ): Promise<void> => {
    try {
      findings = mergeFindings(findings, await analyzer());
    } catch (error) {
      errors.push(
        `${name} analyzer failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  };
  await safe('DOM', () => analyzeDom(document, location.href));
  await safe('Storage', () => [
    ...analyzeStorage(localStorage, 'localStorage', location.href),
    ...analyzeStorage(sessionStorage, 'sessionStorage', location.href),
  ]);
  await safe('JavaScript', scanScripts);
  await chrome.runtime.sendMessage({
    type: 'CONTENT_RESULTS',
    url: location.href,
    findings,
    metrics: {
      pagesScanned: 1,
      httpRequests: 0,
      errors: findings.filter((f) => f.category === 'Errors').length,
      warnings: findings.filter((f) => f.severity !== 'Info').length,
      navigation: capturePerformance(),
    },
    analyzerErrors: errors,
  });
}

installRuntimeCapture();
chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!isRuntimeMessage(message)) return false;
  if (message.type === 'START_SCAN')
    void runScan()
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Scan failed' }),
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
          error: error instanceof Error ? error.message : 'Crawler failed',
        }),
      );
  }
  if (message.type === 'STOP_SCAN') {
    crawlController?.abort();
    sendResponse({ ok: true });
  }
  if (message.type === 'HIGHLIGHT_ELEMENT') {
    const element = document.querySelector(message.selector) as HTMLElement | null;
    if (!element) {
      sendResponse({ ok: false, error: 'Element no longer exists' });
      return false;
    }
    const previous = element.style.outline;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element.style.outline = '3px solid #ffb020';
    setTimeout(() => {
      element.style.outline = previous;
    }, 2000);
    sendResponse({ ok: true, message: 'Element highlighted' });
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
