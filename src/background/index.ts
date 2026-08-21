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
import { deleteScanHistory, loadScanHistory, saveScanHistory, summarizeScan } from './historyStore';

/** 메모리에 보관하는 통신 기록 수. 이를 넘으면 오래된 기록부터 버립니다. */
const maxRecordsInMemory = 50_000;
/** 화면(팝업·패널)에 한 번에 전달하는 통신 기록 수. 전체 건수는 metrics.httpRequests가 유지합니다. */
const maxRecordsForUi = 1_000;
/** 서비스 워커가 다시 시작될 때 복구하려고 IndexedDB에 남기는 통신 기록 수. */
const maxRecordsPersisted = 5_000;
/** 중복 요청 판단용 주소 키 보관 한도. */
const maxRequestKeys = 20_000;
/** 오래된 세션은 복구하지 않고 정리합니다. */
const sessionMaxAgeMs = 24 * 60 * 60 * 1_000;
/** 화면 내 이동(SPA)으로 재검사하는 최소 간격. 잦은 주소 변경에도 재검사가 몰리지 않게 합니다. */
const spaRescanIntervalMs = 3_000;
/** 검사 시작 후 속도·반응성을 계속 관찰하는 최대 시간. 이후에는 화면 쪽 측정을 멈춥니다. */
const vitalsMaxDurationMs = 10 * 60 * 1_000;

const states = new Map<number, ScanState>();
/** 탭별 "방식 + 주소" 요청 횟수. 중복 요청 판단을 O(1)로 처리하기 위한 색인입니다. */
const requestCounts = new Map<number, Map<string, number>>();
const pendingReloads = new Set<number>();
const advancedCaptures = new Set<number>();
const spaRescans = new Map<number, number>();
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

/** 탭이 이미 닫혔거나 다른 사이트로 바뀌었으면 이전 세션을 재사용하지 않습니다. */
async function sessionIsStillValid(state: ScanState, openTabs: Set<number>): Promise<boolean> {
  if (!openTabs.has(state.tabId)) return false;
  if (Date.now() - (state.metrics.startedAt ?? 0) > sessionMaxAgeMs) return false;
  try {
    const tab = await chrome.tabs.get(state.tabId);
    // 접근 권한이 없으면 url이 비어 있습니다. 이 경우에는 탭 존재 여부만으로 판단합니다.
    if (!tab.url) return true;
    return new URL(tab.url).origin === state.origin;
  } catch {
    return false;
  }
}

async function restore(): Promise<void> {
  const [stored, indexedSessions, openTabIds] = await Promise.all([
    chrome.storage.session.get('scanStates'),
    loadCaptureSessions().catch(() => [] as ScanState[]),
    chrome.tabs
      .query({})
      .then(
        (tabs) => new Set(tabs.map((tab) => tab.id).filter((id): id is number => id !== undefined)),
      )
      .catch(() => new Set<number>()),
  ]);
  const raw = stored.scanStates;
  if (raw && typeof raw === 'object')
    for (const [key, value] of Object.entries(raw as Record<string, ScanState>)) {
      const tabId = Number(key);
      if (openTabIds.has(tabId))
        states.set(tabId, { ...value, networkRecords: value.networkRecords ?? [] });
    }
  for (const state of indexedSessions) {
    if (!(await sessionIsStillValid(state, openTabIds))) {
      states.delete(state.tabId);
      void deleteCaptureSession(state.tabId).catch(() => undefined);
      continue;
    }
    state.networkRecords = state.networkRecords ?? [];
    states.set(state.tabId, state);
    rebuildRequestCounts(state);
  }
}
const restored = restore().catch(() => undefined);

function rebuildRequestCounts(state: ScanState): void {
  const counts = new Map<string, number>();
  for (const record of state.networkRecords)
    counts.set(requestKey(record), (counts.get(requestKey(record)) ?? 0) + 1);
  requestCounts.set(state.tabId, counts);
}

function requestKey(record: NetworkRecord): string {
  return `${record.method}${record.url}`;
}

async function persist(tabId?: number): Promise<void> {
  const compact = Object.fromEntries(
    [...states].map(([id, state]) => [id, { ...state, networkRecords: [] }]),
  );
  await chrome.storage.session.set({ scanStates: compact });
  if (tabId !== undefined) {
    const state = states.get(tabId);
    // 통신 기록 전체를 매번 저장하면 IndexedDB 쓰기 비용이 커지므로 최근 기록만 남깁니다.
    if (state)
      await saveCaptureSession({
        ...state,
        networkRecords: state.networkRecords.slice(-maxRecordsPersisted),
      }).catch(() => undefined);
  }
}

/**
 * 검사가 끝나면 요약만 기록으로 남깁니다.
 * 저장이 실패해도 검사 결과 자체는 그대로 사용할 수 있어야 하므로 오류를 삼킵니다.
 */
async function recordHistory(state: ScanState): Promise<void> {
  try {
    const entry = summarizeScan(state, visibleFindings(state.findings, settings));
    if (entry) await saveScanHistory(entry);
  } catch {
    /* 저장 공간을 쓸 수 없어도 검사는 계속 사용할 수 있습니다. */
  }
}

/** 화면으로 보낼 때는 통신 기록을 최근 항목으로 줄여 메시지 크기와 직렬화 비용을 낮춥니다. */
function stateForUi(state: ScanState | undefined): ScanState | undefined {
  if (!state) return undefined;
  return state.networkRecords.length > maxRecordsForUi
    ? { ...state, networkRecords: state.networkRecords.slice(-maxRecordsForUi) }
    : state;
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
    }, 2_000),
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

/** 콘텐츠 스크립트가 돌려준 실패를 검사 상태에 남겨 화면이 '분석 중'에서 멈추지 않게 합니다. */
async function failScan(state: ScanState, reason: string): Promise<string> {
  state.phase = 'Stopped';
  state.metrics.completedAt = Date.now();
  state.analyzerErrors = [...new Set([...state.analyzerErrors, reason])];
  await persist(state.tabId);
  return reason;
}

function failureReason(error: unknown): string {
  return error instanceof Error ? error.message : '알 수 없는 오류';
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
      return { ok: true, state: stateForUi(states.get(message.tabId)) };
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
      requestCounts.delete(message.tabId);
      pendingReloads.add(message.tabId);
      await persist(message.tabId);
      return { ok: true, state: stateForUi(states.get(message.tabId)) };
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
      if (existing?.phase !== 'Reloading') requestCounts.delete(message.tabId);
      pendingReloads.delete(message.tabId);
      await persist(message.tabId);
      try {
        const contentResponse = (await sendToContent(message.tabId, message)) as
          RuntimeResponse | undefined;
        // 콘텐츠 스크립트는 실패를 예외가 아니라 응답으로 돌려주므로 결과를 반드시 확인합니다.
        if (contentResponse && !contentResponse.ok)
          return {
            ok: false,
            error: await failScan(next, `화면 분석에 실패했습니다: ${contentResponse.error}`),
          };
      } catch (error) {
        return {
          ok: false,
          error: await failScan(next, `화면 분석을 시작하지 못했습니다: ${failureReason(error)}`),
        };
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
      return { ok: true, state: stateForUi(states.get(message.tabId)) };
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
        const contentResponse = (await sendToContent(message.tabId, message)) as
          RuntimeResponse | undefined;
        if (contentResponse && !contentResponse.ok)
          return {
            ok: false,
            error: await failScan(
              state,
              `사이트 내부 탐색에 실패했습니다: ${contentResponse.error}`,
            ),
          };
      } catch (error) {
        return {
          ok: false,
          error: await failScan(
            state,
            `사이트 내부 탐색을 시작하지 못했습니다: ${failureReason(error)}`,
          ),
        };
      }
      return { ok: true, state: stateForUi(state) };
    }
    case 'STOP_SCAN': {
      const state = states.get(message.tabId);
      if (state) {
        state.phase = 'Stopped';
        state.metrics.completedAt = Date.now();
        await chrome.tabs.sendMessage(message.tabId, message).catch(() => undefined);
        await persist(message.tabId);
      }
      return { ok: true, state: stateForUi(state) };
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
      await recordHistory(state);
      return { ok: true };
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
      await recordHistory(state);
      return { ok: true };
    }
    case 'NETWORK_RECORD': {
      if (message.source === 'devtools' && advancedCaptures.has(message.tabId)) return { ok: true };
      const state = states.get(message.tabId);
      if (!state || state.phase === 'Stopped') return { ok: true };
      const counts = requestCounts.get(message.tabId) ?? new Map<string, number>();
      const key = requestKey(message.record);
      const previousRequests = counts.get(key) ?? 0;
      counts.set(key, previousRequests + 1);
      // 주소가 매번 달라지는 사이트에서 색인이 무한히 커지지 않도록 오래된 키부터 정리합니다.
      if (counts.size > maxRequestKeys) {
        const oldest = counts.keys().next().value;
        if (oldest !== undefined) counts.delete(oldest);
      }
      requestCounts.set(message.tabId, counts);
      state.findings = mergeFindings(
        state.findings,
        analyzeNetworkRecord(message.record, state.targetUrl, { settings, previousRequests }),
      );
      updateCounts(state);
      state.metrics.httpRequests += 1;
      state.networkRecords.push(message.record);
      if (state.networkRecords.length > maxRecordsInMemory)
        state.networkRecords.splice(0, state.networkRecords.length - maxRecordsInMemory);
      states.set(message.tabId, state);
      if (state.metrics.httpRequests % 250 === 0) await persist(message.tabId);
      else schedulePersist(message.tabId);
      return { ok: true };
    }
    case 'PERFORMANCE_UPDATE': {
      const tabId = sender.tab?.id;
      const state = tabId === undefined ? undefined : states.get(tabId);
      // 진행 중인 검사가 없거나 관찰 시간이 지나면 화면 쪽 측정을 멈추도록 알려
      // 서비스 워커를 불필요하게 깨우지 않습니다.
      if (
        !state ||
        state.phase === 'Stopped' ||
        state.origin !== new URL(message.url).origin ||
        Date.now() - (state.metrics.startedAt ?? 0) > vitalsMaxDurationMs
      )
        return { ok: true, tracking: false };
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
      else schedulePersist(state.tabId);
      return { ok: true, tracking: true };
    }
    case 'HIGHLIGHT_ELEMENT': {
      if (!message.selector || message.selector.length > 1000)
        return { ok: false, error: '화면 요소 위치 정보가 올바르지 않습니다.' };
      try {
        return (await sendToContent(message.tabId, message)) as RuntimeResponse;
      } catch {
        return {
          ok: false,
          error: '현재 페이지와 연결하지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.',
        };
      }
    }
    case 'UPDATE_FINDING_STATUS': {
      const state = states.get(message.tabId);
      if (!state) return { ok: false, error: '검사 결과를 찾을 수 없습니다.' };
      const targets = new Set(message.fingerprints);
      let changed = 0;
      for (const finding of state.findings)
        if (targets.has(finding.fingerprint) && finding.status !== message.status) {
          finding.status = message.status;
          changed += 1;
        }
      if (changed) await persist(message.tabId);
      return { ok: true, state: stateForUi(state), changed };
    }
    case 'GET_SCAN_HISTORY': {
      try {
        return { ok: true, history: await loadScanHistory(message.origin) };
      } catch {
        return { ok: false, error: '검사 기록을 읽지 못했습니다.' };
      }
    }
    case 'DELETE_SCAN_HISTORY': {
      try {
        return { ok: true, deleted: await deleteScanHistory(message.origin) };
      } catch {
        return { ok: false, error: '검사 기록을 삭제하지 못했습니다.' };
      }
    }
    case 'SPA_NAVIGATION': {
      const tabId = sender.tab?.id;
      const state = tabId === undefined ? undefined : states.get(tabId);
      if (
        tabId === undefined ||
        !state ||
        state.phase === 'Stopped' ||
        !isScannableUrl(message.url)
      )
        return { ok: true };
      // targetUrl은 이미 가려진(redacted) 주소이므로 같은 방식으로 가린 값끼리 비교해야 합니다.
      const nextUrl = redactUrl(message.url);
      const lastScan = spaRescans.get(tabId) ?? 0;
      if (
        state.origin !== new URL(message.url).origin ||
        state.targetUrl === nextUrl ||
        Date.now() - lastScan < spaRescanIntervalMs
      )
        return { ok: true };
      spaRescans.set(tabId, Date.now());
      state.targetUrl = nextUrl;
      state.phase = 'Analyzing';
      await persist(state.tabId);
      try {
        await sendToContent(state.tabId, {
          type: 'START_SCAN',
          tabId: state.tabId,
          url: message.url,
        });
      } catch {
        state.phase = 'Completed';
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
  requestCounts.delete(tabId);
  pendingReloads.delete(tabId);
  advancedCaptures.delete(tabId);
  spaRescans.delete(tabId);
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
  const url = tab.url;
  void restored.then(() => {
    const state = states.get(tabId);
    // 같은 탭이 다른 사이트로 이동하면 이전 사이트의 결과를 그대로 보여 주지 않도록 정리합니다.
    if (state && isScannableUrl(url) && state.origin !== new URL(url).origin) {
      states.delete(tabId);
      requestCounts.delete(tabId);
      spaRescans.delete(tabId);
      void deleteCaptureSession(tabId).catch(() => undefined);
      void persist();
      if (!pendingReloads.has(tabId)) return;
    }
    if (!pendingReloads.has(tabId) && states.get(tabId)?.phase !== 'Reloading') return;
    setTimeout(() => {
      void handle({ type: 'START_SCAN', tabId, url }, {} as chrome.runtime.MessageSender);
    }, 350);
  });
});
