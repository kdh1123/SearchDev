import { mergeFindings } from '../core/findings';
import { analyzeNetworkRecord } from '../analyzers/network';
import { analyzeCookies } from '../analyzers/cookies';
import { isRuntimeMessage, isScannableUrl, originPattern } from '../messaging/validation';
import type { NetworkRecord, ScanState } from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import { redactUrl } from '../utils/redact';

const states = new Map<number, ScanState>();
const records = new Map<number, NetworkRecord[]>();

async function restore(): Promise<void> {
  const stored = await chrome.storage.session.get('scanStates');
  const raw = stored.scanStates;
  if (!raw || typeof raw !== 'object') return;
  for (const [key, value] of Object.entries(raw as Record<string, ScanState>))
    states.set(Number(key), { ...value, networkRecords: value.networkRecords ?? [] });
}
const restored = restore().catch(() => undefined);

async function persist(): Promise<void> {
  await chrome.storage.session.set({ scanStates: Object.fromEntries(states) });
}

function freshState(
  tabId: number,
  url: string,
  phase: ScanState['phase'] = 'Recording',
): ScanState {
  return {
    tabId,
    targetUrl: redactUrl(url),
    origin: new URL(url).origin,
    phase,
    findings: [],
    networkRecords: [],
    metrics: { pagesScanned: 0, httpRequests: 0, errors: 0, warnings: 0, startedAt: Date.now() },
    analyzerErrors: [],
  };
}

function updateCounts(state: ScanState): void {
  state.metrics.errors = state.findings.filter(
    (finding) =>
      finding.category === 'Errors' ||
      finding.ruleId === 'network.http-error' ||
      finding.ruleId === 'network.failed',
  ).length;
  state.metrics.warnings = state.findings.filter((finding) => finding.severity !== 'Info').length;
}

async function tabContext(tabId?: number): Promise<TabContext> {
  const tab =
    tabId === undefined
      ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
      : await chrome.tabs.get(tabId);
  const url = tab?.url ?? '';
  const pattern = originPattern(url);
  return {
    tabId: tab?.id,
    title: tab?.title ?? 'Unknown tab',
    url,
    origin: pattern ? new URL(url).origin : '',
    supported: isScannableUrl(url),
    permissionGranted: pattern ? await chrome.permissions.contains({ origins: [pattern] }) : false,
    cookiePermissionGranted: await chrome.permissions.contains({ permissions: ['cookies'] }),
  };
}

async function sendToContent(tabId: number, message: object): Promise<unknown> {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: false },
      files: ['assets/content.js'],
    });
    return chrome.tabs.sendMessage(tabId, message);
  }
}

async function isCurrentTabScope(tabId: number, url: string): Promise<boolean> {
  try {
    const current = await chrome.tabs.get(tabId);
    if (!current.url) return false;
    return new URL(current.url).origin === new URL(url).origin;
  } catch {
    return false;
  }
}

async function handle(
  message: unknown,
  sender: chrome.runtime.MessageSender,
): Promise<RuntimeResponse> {
  await restored;
  if (!isRuntimeMessage(message)) return { ok: false, error: 'Invalid message schema' };
  switch (message.type) {
    case 'GET_TAB_CONTEXT':
      return { ok: true, context: await tabContext(message.tabId) };
    case 'GET_STATE':
      return { ok: true, state: states.get(message.tabId) };
    case 'RESET_SCAN': {
      if (!isScannableUrl(message.url)) return { ok: false, error: 'This URL cannot be scanned' };
      states.set(message.tabId, freshState(message.tabId, message.url, 'Reloading'));
      records.set(message.tabId, []);
      await persist();
      return { ok: true, state: states.get(message.tabId) };
    }
    case 'START_SCAN': {
      if (!isScannableUrl(message.url)) return { ok: false, error: 'This URL cannot be scanned' };
      if (!(await isCurrentTabScope(message.tabId, message.url)))
        return { ok: false, error: 'Requested URL is outside the current tab origin' };
      const pattern = originPattern(message.url);
      if (!pattern || !(await chrome.permissions.contains({ origins: [pattern] })))
        return { ok: false, error: 'Site permission is required' };
      const existing = states.get(message.tabId);
      states.set(
        message.tabId,
        existing
          ? { ...existing, phase: 'Analyzing', targetUrl: redactUrl(message.url) }
          : freshState(message.tabId, message.url, 'Analyzing'),
      );
      await persist();
      await sendToContent(message.tabId, message);
      if (await chrome.permissions.contains({ permissions: ['cookies'] })) {
        const cookieMetadata = await chrome.cookies.getAll({ url: message.url });
        const current = states.get(message.tabId);
        if (current) {
          current.findings = mergeFindings(
            current.findings,
            analyzeCookies(cookieMetadata, message.url),
          );
          updateCounts(current);
          await persist();
        }
      }
      return { ok: true, state: states.get(message.tabId) };
    }
    case 'START_CRAWL': {
      if (
        !isScannableUrl(message.url) ||
        message.maxPages < 1 ||
        message.maxPages > 100 ||
        message.maxDepth < 0 ||
        message.maxDepth > 5
      )
        return { ok: false, error: 'Invalid crawler scope' };
      if (!(await isCurrentTabScope(message.tabId, message.url)))
        return { ok: false, error: 'Crawler URL is outside the current tab origin' };
      const pattern = originPattern(message.url);
      if (!pattern || !(await chrome.permissions.contains({ origins: [pattern] })))
        return { ok: false, error: 'Site permission is required' };
      const state =
        states.get(message.tabId) ?? freshState(message.tabId, message.url, 'Analyzing');
      state.phase = 'Analyzing';
      states.set(message.tabId, state);
      await persist();
      await sendToContent(message.tabId, message);
      return { ok: true, state };
    }
    case 'STOP_SCAN': {
      const state = states.get(message.tabId);
      if (state) {
        state.phase = 'Stopped';
        state.metrics.completedAt = Date.now();
        await chrome.tabs.sendMessage(message.tabId, message).catch(() => undefined);
        await persist();
      }
      return { ok: true, state };
    }
    case 'CRAWL_RESULTS': {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return { ok: false, error: 'Crawler results require a tab sender' };
      if (!sender.tab?.url || new URL(sender.tab.url).origin !== new URL(message.url).origin)
        return { ok: false, error: 'Crawler result origin mismatch' };
      const state = states.get(tabId) ?? freshState(tabId, message.url, 'Analyzing');
      state.findings = mergeFindings(state.findings, message.findings);
      updateCounts(state);
      state.metrics.pagesScanned = Math.max(state.metrics.pagesScanned, message.pagesScanned);
      state.metrics.completedAt = Date.now();
      state.phase = 'Completed';
      state.analyzerErrors = [...new Set([...state.analyzerErrors, ...message.analyzerErrors])];
      states.set(tabId, state);
      await persist();
      return { ok: true, state };
    }
    case 'CONTENT_RESULTS': {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return { ok: false, error: 'Content results require a tab sender' };
      if (!sender.tab?.url || new URL(sender.tab.url).origin !== new URL(message.url).origin)
        return { ok: false, error: 'Content result origin mismatch' };
      const state = states.get(tabId) ?? freshState(tabId, message.url, 'Analyzing');
      state.findings = mergeFindings(state.findings, message.findings);
      state.metrics = {
        ...state.metrics,
        ...message.metrics,
        httpRequests: state.metrics.httpRequests,
        startedAt: state.metrics.startedAt,
        completedAt: Date.now(),
      };
      state.analyzerErrors = [...new Set([...state.analyzerErrors, ...message.analyzerErrors])];
      updateCounts(state);
      state.phase = 'Completed';
      states.set(tabId, state);
      await persist();
      return { ok: true, state };
    }
    case 'NETWORK_RECORD': {
      const state = states.get(message.tabId);
      if (!state || state.phase === 'Stopped') return { ok: true };
      const prior = records.get(message.tabId) ?? [];
      state.findings = mergeFindings(
        state.findings,
        analyzeNetworkRecord(message.record, state.targetUrl, prior),
      );
      updateCounts(state);
      state.metrics.httpRequests += 1;
      state.networkRecords.push(message.record);
      if (state.networkRecords.length > 1000)
        state.networkRecords.splice(0, state.networkRecords.length - 1000);
      prior.push(message.record);
      if (prior.length > 5000) prior.splice(0, prior.length - 5000);
      records.set(message.tabId, prior);
      states.set(message.tabId, state);
      if (state.metrics.httpRequests % 10 === 0) await persist();
      return { ok: true };
    }
    case 'HIGHLIGHT_ELEMENT': {
      if (!message.selector || message.selector.length > 1000)
        return { ok: false, error: 'Invalid selector' };
      const result = (await sendToContent(message.tabId, message)) as RuntimeResponse;
      return result;
    }
    case 'SPA_NAVIGATION': {
      const tabId = sender.tab?.id;
      const state = tabId === undefined ? undefined : states.get(tabId);
      if (
        state &&
        state.phase !== 'Stopped' &&
        isScannableUrl(message.url) &&
        state.origin === new URL(message.url).origin &&
        state.targetUrl !== message.url
      ) {
        state.targetUrl = redactUrl(message.url);
        state.phase = 'Analyzing';
        await persist();
        await sendToContent(state.tabId, {
          type: 'START_SCAN',
          tabId: state.tabId,
          url: message.url,
        });
      }
      return { ok: true };
    }
  }
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  void handle(message, sender)
    .then(sendResponse)
    .catch((error: unknown) =>
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : 'Unexpected extension error',
      }),
    );
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  states.delete(tabId);
  records.delete(tabId);
  void persist();
});
