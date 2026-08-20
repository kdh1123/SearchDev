import { mergeFindings } from '../core/findings';
import { analyzeNetworkRecord } from '../analyzers/network';
import { analyzeCookies } from '../analyzers/cookies';
import { isRuntimeMessage, isScannableUrl, originPattern } from '../messaging/validation';
import type { NetworkRecord, ScanState } from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import { redactHeaders, redactUrl } from '../utils/redact';
import { defaultRuleSettings, normalizeRuleSettings, visibleFindings } from '../core/settings';
import type { RuleSettings } from '../types/finding';
import { deleteCaptureSession, loadCaptureSessions, saveCaptureSession } from './sessionStore';

const states = new Map<number, ScanState>();
const records = new Map<number, NetworkRecord[]>();
const pendingReloads = new Set<number>();
const advancedCaptures = new Set<number>();
const persistTimers = new Map<number, ReturnType<typeof setTimeout>>();
interface DebugRequest {
  url: string;
  method: string;
  startedAt: number;
  monotonicStartedAt: number;
  requestHeaders: Record<string, string>;
  response?: {
    status: number;
    statusText: string;
    mimeType: string;
    protocol?: string;
    responseHeaders: Record<string, string>;
    fromCache: boolean;
  };
}
const debugRequests = new Map<string, DebugRequest>();
const advancedBuildAvailable =
  chrome.runtime.getManifest().permissions?.includes('debugger') === true;
let settings: RuleSettings = defaultRuleSettings;

const settingsRestored = chrome.storage.local
  .get('ruleSettings')
  .then((stored) => {
    settings = normalizeRuleSettings(stored.ruleSettings as Partial<RuleSettings> | undefined);
  })
  .catch(() => undefined);

async function restore(): Promise<void> {
  const [stored, indexedSessions] = await Promise.all([
    chrome.storage.session.get('scanStates'),
    loadCaptureSessions().catch(() => []),
  ]);
  const raw = stored.scanStates;
  if (raw && typeof raw === 'object')
    for (const [key, value] of Object.entries(raw as Record<string, ScanState>))
      states.set(Number(key), { ...value, networkRecords: value.networkRecords ?? [] });
  for (const state of indexedSessions) {
    states.set(state.tabId, state);
    records.set(state.tabId, state.networkRecords.slice(-5_000));
  }
}
const restored = restore().catch(() => undefined);

async function persist(tabId?: number): Promise<void> {
  const compact = Object.fromEntries(
    [...states].map(([id, state]) => [id, { ...state, networkRecords: [] }]),
  );
  await chrome.storage.session.set({ scanStates: compact });
  if (tabId !== undefined) {
    const state = states.get(tabId);
    if (state) await saveCaptureSession(state).catch(() => undefined);
  }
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
  const findings = visibleFindings(state.findings, settings);
  state.metrics.errors = findings.filter(
    (finding) =>
      finding.category === 'Errors' ||
      finding.ruleId === 'network.http-error' ||
      finding.ruleId === 'network.failed',
  ).length;
  state.metrics.warnings = findings.filter((finding) => finding.severity !== 'Info').length;
}

function schedulePersist(tabId: number): void {
  const prior = persistTimers.get(tabId);
  if (prior) clearTimeout(prior);
  persistTimers.set(
    tabId,
    setTimeout(() => {
      persistTimers.delete(tabId);
      void persist(tabId);
    }, 1_000),
  );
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
    advancedBuildAvailable,
    advancedCaptureActive: tab?.id !== undefined && advancedCaptures.has(tab.id),
  };
}

function debuggerHeaders(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  return redactHeaders(
    Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 200)
        .map(([key, item]) => [key.slice(0, 200), String(item).slice(0, 10_000)]),
    ),
  );
}

function debugKey(tabId: number, requestId: string): string {
  return `${tabId}:${requestId}`;
}

function clearDebugRequests(tabId: number): void {
  for (const key of debugRequests.keys())
    if (key.startsWith(`${tabId}:`)) debugRequests.delete(key);
}

function emitDebugRecord(
  tabId: number,
  requestId: string,
  request: DebugRequest,
  transferSize = 0,
  redirectUrl?: string,
): void {
  const response = request.response;
  const record: NetworkRecord = {
    requestId: `debugger:${requestId}:${request.startedAt}`,
    url: redactUrl(request.url),
    method: request.method,
    status: response?.status ?? 0,
    statusText: response?.statusText ?? '',
    mimeType: response?.mimeType ?? '',
    startedAt: request.startedAt,
    duration: Math.max(0, performance.now() - request.monotonicStartedAt),
    transferSize: Math.max(0, transferSize),
    resourceSize: Math.max(0, transferSize),
    protocol: response?.protocol,
    fromCache: response?.fromCache ?? false,
    requestHeaders: request.requestHeaders,
    responseHeaders: response?.responseHeaders ?? {},
    redirectUrl: redirectUrl ? redactUrl(redirectUrl) : undefined,
  };
  void handle(
    { type: 'NETWORK_RECORD', tabId, record, source: 'debugger' },
    {} as chrome.runtime.MessageSender,
  );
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
  await settingsRestored;
  if (!isRuntimeMessage(message))
    return { ok: false, error: '확장 프로그램 내부 메시지 형식이 올바르지 않습니다.' };
  switch (message.type) {
    case 'GET_TAB_CONTEXT':
      return { ok: true, context: await tabContext(message.tabId) };
    case 'GET_STATE':
      return { ok: true, state: states.get(message.tabId) };
    case 'GET_SETTINGS':
      return { ok: true, settings };
    case 'UPDATE_SETTINGS': {
      settings = normalizeRuleSettings(message.settings);
      await chrome.storage.local.set({ ruleSettings: settings });
      for (const state of states.values()) updateCounts(state);
      await persist();
      return { ok: true, settings };
    }
    case 'START_ADVANCED_CAPTURE': {
      if (!advancedBuildAvailable || !chrome.debugger)
        return { ok: false, error: '이 기능은 고급 로컬 빌드에서만 사용할 수 있습니다.' };
      if (!advancedCaptures.has(message.tabId)) {
        await chrome.debugger.attach({ tabId: message.tabId }, '1.3');
        await chrome.debugger.sendCommand({ tabId: message.tabId }, 'Network.enable');
        advancedCaptures.add(message.tabId);
      }
      return { ok: true, message: '고급 통신 분석을 시작했습니다.' };
    }
    case 'STOP_ADVANCED_CAPTURE': {
      if (advancedCaptures.has(message.tabId) && chrome.debugger) {
        await chrome.debugger.detach({ tabId: message.tabId }).catch(() => undefined);
        advancedCaptures.delete(message.tabId);
        clearDebugRequests(message.tabId);
      }
      return { ok: true, message: '고급 통신 분석을 중지했습니다.' };
    }
    case 'RESET_SCAN': {
      if (!isScannableUrl(message.url))
        return { ok: false, error: '이 주소는 검사할 수 없습니다.' };
      states.set(message.tabId, freshState(message.tabId, message.url, 'Reloading'));
      records.set(message.tabId, []);
      pendingReloads.add(message.tabId);
      await persist(message.tabId);
      return { ok: true, state: states.get(message.tabId) };
    }
    case 'START_SCAN': {
      if (!isScannableUrl(message.url))
        return { ok: false, error: '이 주소는 검사할 수 없습니다.' };
      if (!(await isCurrentTabScope(message.tabId, message.url)))
        return { ok: false, error: '요청한 주소가 현재 탭의 사이트 범위를 벗어났습니다.' };
      const pattern = originPattern(message.url);
      if (!pattern || !(await chrome.permissions.contains({ origins: [pattern] })))
        return { ok: false, error: '현재 사이트 접근 허용이 필요합니다.' };
      const existing = states.get(message.tabId);
      const next =
        existing?.phase === 'Reloading'
          ? { ...existing, phase: 'Analyzing' as const, targetUrl: redactUrl(message.url) }
          : freshState(message.tabId, message.url, 'Analyzing');
      states.set(message.tabId, next);
      if (existing?.phase !== 'Reloading') records.set(message.tabId, []);
      pendingReloads.delete(message.tabId);
      await persist(message.tabId);
      try {
        await sendToContent(message.tabId, message);
      } catch (error) {
        next.phase = 'Stopped';
        next.metrics.completedAt = Date.now();
        next.analyzerErrors = [
          ...new Set([
            ...next.analyzerErrors,
            `화면 분석을 시작하지 못했습니다: ${error instanceof Error ? error.message : '알 수 없는 오류'}`,
          ]),
        ];
        await persist(message.tabId);
        return { ok: false, error: next.analyzerErrors.at(-1)! };
      }
      if (await chrome.permissions.contains({ permissions: ['cookies'] })) {
        const cookieMetadata = await chrome.cookies.getAll({ url: message.url });
        const current = states.get(message.tabId);
        if (current) {
          current.findings = mergeFindings(
            current.findings,
            analyzeCookies(cookieMetadata, message.url),
          );
          updateCounts(current);
          await persist(message.tabId);
        }
      }
      return { ok: true, state: states.get(message.tabId) };
    }
    case 'PREVIEW_CRAWL': {
      if (
        !isScannableUrl(message.url) ||
        message.maxPages < 1 ||
        message.maxPages > 100 ||
        message.maxDepth < 0 ||
        message.maxDepth > 5
      )
        return { ok: false, error: '사이트 내부 탐색 범위가 올바르지 않습니다.' };
      if (!(await isCurrentTabScope(message.tabId, message.url)))
        return { ok: false, error: '탐색 주소가 현재 사이트 범위를 벗어났습니다.' };
      const pattern = originPattern(message.url);
      if (!pattern || !(await chrome.permissions.contains({ origins: [pattern] })))
        return { ok: false, error: '현재 사이트 접근 허용이 필요합니다.' };
      return (await sendToContent(message.tabId, message)) as RuntimeResponse;
    }
    case 'START_CRAWL': {
      if (
        !isScannableUrl(message.url) ||
        message.maxPages < 1 ||
        message.maxPages > 100 ||
        message.maxDepth < 0 ||
        message.maxDepth > 5
      )
        return { ok: false, error: '사이트 내부 탐색 범위가 올바르지 않습니다.' };
      if (!(await isCurrentTabScope(message.tabId, message.url)))
        return { ok: false, error: '탐색 주소가 현재 사이트 범위를 벗어났습니다.' };
      const pattern = originPattern(message.url);
      if (!pattern || !(await chrome.permissions.contains({ origins: [pattern] })))
        return { ok: false, error: '현재 사이트 접근 허용이 필요합니다.' };
      const state =
        states.get(message.tabId) ?? freshState(message.tabId, message.url, 'Analyzing');
      state.phase = 'Analyzing';
      states.set(message.tabId, state);
      await persist(message.tabId);
      try {
        await sendToContent(message.tabId, message);
      } catch (error) {
        state.phase = 'Stopped';
        state.metrics.completedAt = Date.now();
        state.analyzerErrors.push(
          `사이트 내부 탐색을 시작하지 못했습니다: ${error instanceof Error ? error.message : '알 수 없는 오류'}`,
        );
        await persist(message.tabId);
        return { ok: false, error: state.analyzerErrors.at(-1)! };
      }
      return { ok: true, state };
    }
    case 'STOP_SCAN': {
      const state = states.get(message.tabId);
      if (state) {
        state.phase = 'Stopped';
        state.metrics.completedAt = Date.now();
        await chrome.tabs.sendMessage(message.tabId, message).catch(() => undefined);
        await persist(message.tabId);
      }
      return { ok: true, state };
    }
    case 'CRAWL_RESULTS': {
      const tabId = sender.tab?.id;
      if (tabId === undefined)
        return { ok: false, error: '탐색 결과를 보낸 탭을 확인할 수 없습니다.' };
      if (!sender.tab?.url || new URL(sender.tab.url).origin !== new URL(message.url).origin)
        return { ok: false, error: '탐색 결과의 사이트 범위가 일치하지 않습니다.' };
      const state = states.get(tabId) ?? freshState(tabId, message.url, 'Analyzing');
      state.findings = mergeFindings(state.findings, message.findings);
      updateCounts(state);
      state.metrics.pagesScanned = Math.max(state.metrics.pagesScanned, message.pagesScanned);
      state.metrics.completedAt = Date.now();
      state.phase = 'Completed';
      state.analyzerErrors = [...new Set([...state.analyzerErrors, ...message.analyzerErrors])];
      states.set(tabId, state);
      await persist(tabId);
      return { ok: true, state };
    }
    case 'CONTENT_RESULTS': {
      const tabId = sender.tab?.id;
      if (tabId === undefined)
        return { ok: false, error: '화면 분석 결과를 보낸 탭을 확인할 수 없습니다.' };
      if (!sender.tab?.url || new URL(sender.tab.url).origin !== new URL(message.url).origin)
        return { ok: false, error: '화면 분석 결과의 사이트 범위가 일치하지 않습니다.' };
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
      await persist(tabId);
      return { ok: true, state };
    }
    case 'NETWORK_RECORD': {
      if (message.source === 'devtools' && advancedCaptures.has(message.tabId)) return { ok: true };
      const state = states.get(message.tabId);
      if (!state || state.phase === 'Stopped') return { ok: true };
      const prior = records.get(message.tabId) ?? [];
      state.findings = mergeFindings(
        state.findings,
        analyzeNetworkRecord(message.record, state.targetUrl, prior, settings),
      );
      updateCounts(state);
      state.metrics.httpRequests += 1;
      state.networkRecords.push(message.record);
      if (state.networkRecords.length > 50_000)
        state.networkRecords.splice(0, state.networkRecords.length - 50_000);
      prior.push(message.record);
      if (prior.length > 5000) prior.splice(0, prior.length - 5000);
      records.set(message.tabId, prior);
      states.set(message.tabId, state);
      if (state.metrics.httpRequests % 250 === 0) await persist(message.tabId);
      else schedulePersist(message.tabId);
      return { ok: true };
    }
    case 'PERFORMANCE_UPDATE': {
      const tabId = sender.tab?.id;
      const state = tabId === undefined ? undefined : states.get(tabId);
      if (!state || state.origin !== new URL(message.url).origin) return { ok: true };
      state.metrics.navigation = {
        ...state.metrics.navigation,
        fcp: message.snapshot.fcp ?? state.metrics.navigation?.fcp,
        lcp: message.snapshot.lcp ?? state.metrics.navigation?.lcp,
        cls: message.snapshot.cls ?? state.metrics.navigation?.cls,
        inp: message.snapshot.inp ?? state.metrics.navigation?.inp,
      };
      state.metrics.webVitalsHistory = [
        ...(state.metrics.webVitalsHistory ?? []),
        message.snapshot,
      ].slice(-120);
      if (message.snapshot.final) await persist(tabId);
      return { ok: true, state };
    }
    case 'HIGHLIGHT_ELEMENT': {
      if (!message.selector || message.selector.length > 1000)
        return { ok: false, error: '화면 요소 위치 정보가 올바르지 않습니다.' };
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
        await persist(state.tabId);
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
        error:
          error instanceof Error
            ? error.message
            : '예상하지 못한 확장 프로그램 오류가 발생했습니다.',
      }),
    );
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  states.delete(tabId);
  records.delete(tabId);
  pendingReloads.delete(tabId);
  advancedCaptures.delete(tabId);
  clearDebugRequests(tabId);
  const timer = persistTimers.get(tabId);
  if (timer) clearTimeout(timer);
  persistTimers.delete(tabId);
  void deleteCaptureSession(tabId).catch(() => undefined);
  void persist();
});

chrome.debugger?.onDetach.addListener((source) => {
  if (source.tabId !== undefined) {
    advancedCaptures.delete(source.tabId);
    clearDebugRequests(source.tabId);
  }
});

chrome.debugger?.onEvent.addListener((source, method, rawParams) => {
  const tabId = source.tabId;
  if (tabId === undefined || !advancedCaptures.has(tabId)) return;
  const params = (rawParams ?? {}) as Record<string, unknown>;
  const requestId = String(params.requestId ?? '');
  if (!requestId) return;
  const key = debugKey(tabId, requestId);
  if (method === 'Network.requestWillBeSent') {
    const request = (params.request ?? {}) as Record<string, unknown>;
    const previous = debugRequests.get(key);
    const redirect = params.redirectResponse as Record<string, unknown> | undefined;
    if (previous && redirect) {
      previous.response = {
        status: Number(redirect.status ?? 0),
        statusText: String(redirect.statusText ?? ''),
        mimeType: String(redirect.mimeType ?? ''),
        protocol: String(redirect.protocol ?? ''),
        responseHeaders: debuggerHeaders(redirect.headers),
        fromCache: Boolean(redirect.fromDiskCache),
      };
      emitDebugRecord(tabId, requestId, previous, 0, String(request.url ?? ''));
    }
    debugRequests.set(key, {
      url: String(request.url ?? ''),
      method: String(request.method ?? 'GET'),
      startedAt: Date.now(),
      monotonicStartedAt: performance.now(),
      requestHeaders: debuggerHeaders(request.headers),
    });
  }
  if (method === 'Network.responseReceived') {
    const current = debugRequests.get(key);
    const response = params.response as Record<string, unknown> | undefined;
    if (current && response)
      current.response = {
        status: Number(response.status ?? 0),
        statusText: String(response.statusText ?? ''),
        mimeType: String(response.mimeType ?? ''),
        protocol: String(response.protocol ?? ''),
        responseHeaders: debuggerHeaders(response.headers),
        fromCache: Boolean(response.fromDiskCache),
      };
  }
  if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
    const current = debugRequests.get(key);
    if (current) emitDebugRecord(tabId, requestId, current, Number(params.encodedDataLength ?? 0));
    debugRequests.delete(key);
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  void restored.then(() => {
    if (!pendingReloads.has(tabId) && states.get(tabId)?.phase !== 'Reloading') return;
    setTimeout(() => {
      void handle({ type: 'START_SCAN', tabId, url: tab.url! }, {} as chrome.runtime.MessageSender);
    }, 350);
  });
});
