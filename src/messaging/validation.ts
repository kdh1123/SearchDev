import type { RuntimeMessage } from '../types/messages';
import { categories, confidences, findingStatuses, severities } from '../types/finding';

const allowed = new Set<RuntimeMessage['type']>([
  'GET_TAB_CONTEXT',
  'GET_STATE',
  'GET_SETTINGS',
  'UPDATE_SETTINGS',
  'START_ADVANCED_CAPTURE',
  'STOP_ADVANCED_CAPTURE',
  'START_SCAN',
  'PREVIEW_CRAWL',
  'STOP_SCAN',
  'CONTENT_RESULTS',
  'NETWORK_RECORD',
  'PERFORMANCE_UPDATE',
  'RESET_SCAN',
  'HIGHLIGHT_ELEMENT',
  'UPDATE_FINDING_STATUS',
  'GET_SCAN_HISTORY',
  'DELETE_SCAN_HISTORY',
  'SPA_NAVIGATION',
  'START_CRAWL',
  'CRAWL_RESULTS',
]);

export function isRuntimeMessage(value: unknown): value is RuntimeMessage {
  if (!value || typeof value !== 'object') return false;
  const type = Reflect.get(value, 'type');
  if (typeof type !== 'string' || !allowed.has(type as RuntimeMessage['type'])) return false;
  if (
    'tabId' in value &&
    Reflect.get(value, 'tabId') !== undefined &&
    typeof Reflect.get(value, 'tabId') !== 'number'
  )
    return false;
  if ('url' in value && typeof Reflect.get(value, 'url') !== 'string') return false;
  if (type === 'HIGHLIGHT_ELEMENT' && typeof Reflect.get(value, 'selector') !== 'string')
    return false;
  if (type === 'UPDATE_FINDING_STATUS') {
    const fingerprints = Reflect.get(value, 'fingerprints');
    if (
      !Array.isArray(fingerprints) ||
      fingerprints.length < 1 ||
      fingerprints.length > 50_000 ||
      !fingerprints.every(
        (item) => typeof item === 'string' && item.length > 0 && item.length <= 200,
      )
    )
      return false;
    if (!isFindingStatus(Reflect.get(value, 'status'))) return false;
  }
  if (type === 'GET_SCAN_HISTORY' || type === 'DELETE_SCAN_HISTORY') {
    const origin = Reflect.get(value, 'origin');
    if (origin !== undefined && (typeof origin !== 'string' || origin.length > 2_000)) return false;
  }
  if (
    (type === 'START_CRAWL' || type === 'PREVIEW_CRAWL') &&
    (typeof Reflect.get(value, 'maxPages') !== 'number' ||
      typeof Reflect.get(value, 'maxDepth') !== 'number')
  )
    return false;
  if (type === 'CONTENT_RESULTS' || type === 'CRAWL_RESULTS') {
    const findings = Reflect.get(value, 'findings');
    const errors = Reflect.get(value, 'analyzerErrors');
    if (!Array.isArray(findings) || findings.length > 5000 || !findings.every(isFinding))
      return false;
    if (
      !Array.isArray(errors) ||
      errors.length > 100 ||
      !errors.every((error) => typeof error === 'string' && error.length <= 1000)
    )
      return false;
  }
  if (type === 'CONTENT_RESULTS' && !isMetrics(Reflect.get(value, 'metrics'))) return false;
  if (type === 'CRAWL_RESULTS') {
    const pagesScanned = Reflect.get(value, 'pagesScanned');
    if (
      typeof pagesScanned !== 'number' ||
      !Number.isFinite(pagesScanned) ||
      pagesScanned < 0 ||
      pagesScanned > 100
    )
      return false;
  }
  if (type === 'NETWORK_RECORD' && !isNetworkRecord(Reflect.get(value, 'record'))) return false;
  if (
    type === 'NETWORK_RECORD' &&
    Reflect.get(value, 'source') !== undefined &&
    !['devtools', 'debugger'].includes(String(Reflect.get(value, 'source')))
  )
    return false;
  if (type === 'UPDATE_SETTINGS' && !isRuleSettings(Reflect.get(value, 'settings'))) return false;
  if (type === 'PERFORMANCE_UPDATE' && !isWebVitalsSnapshot(Reflect.get(value, 'snapshot')))
    return false;
  return true;
}

function isFindingStatus(value: unknown): value is (typeof findingStatuses)[number] {
  return findingStatuses.includes(value as (typeof findingStatuses)[number]);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFinding(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const strings = [
    'id',
    'fingerprint',
    'ruleId',
    'title',
    'description',
    'whyItMatters',
    'url',
    'origin',
    'recommendation',
  ];
  if (
    !strings.every(
      (key) => typeof value[key] === 'string' && (value[key] as string).length <= 10_000,
    )
  )
    return false;
  if (
    !categories.includes(value.category as (typeof categories)[number]) ||
    !severities.includes(value.severity as (typeof severities)[number]) ||
    !confidences.includes(value.confidence as (typeof confidences)[number])
  )
    return false;
  if (
    !isPlainObject(value.evidence) ||
    typeof value.evidence.summary !== 'string' ||
    value.evidence.summary.length > 10_000
  )
    return false;
  if (
    value.evidence.snippet !== undefined &&
    (typeof value.evidence.snippet !== 'string' || value.evidence.snippet.length > 20_000)
  )
    return false;
  if (
    value.evidence.metadata !== undefined &&
    (!isPlainObject(value.evidence.metadata) ||
      Object.keys(value.evidence.metadata).length > 100 ||
      Object.values(value.evidence.metadata).some(
        (item) => !['string', 'number', 'boolean'].includes(typeof item) && item !== null,
      ))
  )
    return false;
  const optionalStrings = ['selector', 'sourceFile', 'requestId'];
  if (
    optionalStrings.some(
      (key) =>
        value[key] !== undefined &&
        (typeof value[key] !== 'string' || (value[key] as string).length > 10_000),
    )
  )
    return false;
  const optionalNumbers = ['line', 'column'];
  if (
    optionalNumbers.some(
      (key) =>
        value[key] !== undefined &&
        (typeof value[key] !== 'number' || !Number.isFinite(value[key])),
    )
  )
    return false;
  if (value.status !== undefined && !isFindingStatus(value.status)) return false;
  return (
    typeof value.timestamp === 'number' &&
    Number.isFinite(value.timestamp) &&
    typeof value.occurrences === 'number' &&
    value.occurrences >= 1 &&
    value.occurrences <= 100_000 &&
    Array.isArray(value.references) &&
    value.references.length <= 20 &&
    value.references.every((reference) => typeof reference === 'string' && reference.length <= 2000)
  );
}

function isMetrics(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const numbers = ['pagesScanned', 'httpRequests', 'errors', 'warnings'];
  if (
    !numbers.every(
      (key) =>
        typeof value[key] === 'number' &&
        Number.isFinite(value[key] as number) &&
        (value[key] as number) >= 0 &&
        (value[key] as number) <= 1_000_000,
    )
  )
    return false;
  if (
    value.navigation !== undefined &&
    (!isPlainObject(value.navigation) ||
      Object.values(value.navigation).some(
        // 측정되지 않은 항목은 undefined로 전달될 수 있으므로 허용합니다.
        (item) => item !== undefined && (typeof item !== 'number' || !Number.isFinite(item)),
      ))
  )
    return false;
  return true;
}

function isStringRecord(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    Object.keys(value).length <= 200 &&
    Object.entries(value).every(
      ([key, item]) => key.length <= 200 && typeof item === 'string' && item.length <= 10_000,
    )
  );
}

function isNetworkRecord(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  return (
    ['requestId', 'url', 'method', 'statusText', 'mimeType'].every(
      (key) => typeof value[key] === 'string' && (value[key] as string).length <= 10_000,
    ) &&
    ['status', 'startedAt', 'duration', 'transferSize', 'resourceSize'].every(
      (key) =>
        typeof value[key] === 'number' &&
        Number.isFinite(value[key] as number) &&
        Math.abs(value[key] as number) <= 1e15,
    ) &&
    typeof value.fromCache === 'boolean' &&
    isStringRecord(value.requestHeaders) &&
    isStringRecord(value.responseHeaders) &&
    (value.redirectUrl === undefined ||
      (typeof value.redirectUrl === 'string' && value.redirectUrl.length <= 10_000))
  );
}

function isRuleSettings(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const numbers = [
    'slowRequestMs',
    'verySlowRequestMs',
    'largeScriptBytes',
    'largeImageBytes',
    'largeOtherBytes',
    'maxDomNodes',
    'maxDomDepth',
    'maxShadowRoots',
    'maxSameOriginFrames',
    'domTimeBudgetMs',
  ];
  return (
    ['quick', 'standard', 'thorough'].includes(String(value.scanPreset)) &&
    numbers.every((key) => typeof value[key] === 'number' && Number.isFinite(value[key])) &&
    ['suppressedRuleIds', 'baselineFingerprints'].every(
      (key) =>
        Array.isArray(value[key]) &&
        (value[key] as unknown[]).length <= 50_000 &&
        (value[key] as unknown[]).every((item) => typeof item === 'string' && item.length <= 1_000),
    )
  );
}

function isWebVitalsSnapshot(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  if (
    typeof value.observedAt !== 'number' ||
    !Number.isFinite(value.observedAt) ||
    typeof value.final !== 'boolean' ||
    !['visible', 'hidden', 'prerender', 'unloaded'].includes(String(value.visibility))
  )
    return false;
  return ['fcp', 'lcp', 'cls', 'inp'].every(
    (key) =>
      value[key] === undefined || (typeof value[key] === 'number' && Number.isFinite(value[key])),
  );
}

export function isScannableUrl(raw: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(raw).protocol);
  } catch {
    return false;
  }
}

export function originPattern(raw: string): string | null {
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) ? `${url.origin}/*` : null;
  } catch {
    return null;
  }
}
