import type { Finding } from '../types/finding';
import type { ScanHistoryEntry } from '../background/historyStore';
import { ruleFamily } from './health';
import { fingerprint } from '../utils/fingerprint';

/**
 * "같은 문제"를 지문보다 느슨하게 판정하는 열쇠입니다.
 *
 * 지문(fingerprint)은 규칙·주소·선택자·줄 번호·근거 요약을 모두 합치기 때문에, 화면 구조가 조금만
 * 바뀌어도 같은 문제가 "새 문제 + 사라진 문제"로 갈라져 보입니다. 문제 열쇠는 규칙 묶음과 페이지
 * 경로만 사용하므로, 요소가 옮겨 가거나 근거 문구가 달라져도 같은 문제로 이어서 추적합니다.
 * 되돌릴 수 없는 해시라는 점은 지문과 같습니다.
 */
export function issueKey(finding: Pick<Finding, 'ruleId' | 'url'>): string {
  return fingerprint([ruleFamily(finding.ruleId), pagePath(finding.url)]);
}

/** 질의 문자열과 조각(fragment)을 뺀 페이지 경로. 같은 화면을 한 단위로 묶습니다. */
export function pagePath(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return rawUrl;
  }
}

export interface ScanComparison {
  /** 이전 검사에 같은 문제가 아예 없었던 항목 */
  added: Finding[];
  /** 지문까지 똑같이 그대로인 항목 */
  unchanged: Finding[];
  /** 같은 문제지만 위치나 근거가 달라진 항목. 새 문제로 세지 않습니다. */
  moved: Finding[];
  /** 이전 검사에 있었지만 지금은 어떤 형태로도 발견되지 않은 문제의 열쇠 */
  resolved: string[];
  /**
   * 한 번 사라졌다가 다시 나타난 문제.
   * 지금 존재하고, 더 오래된 검사에도 있었지만, 그 사이 어느 검사에서는 없었던 항목입니다.
   */
  recurring: Finding[];
}

/**
 * 예전에 저장된 기록에는 문제 열쇠가 없습니다. 그런 기록과 비교할 때는 지문만으로 판정하고,
 * 위치 변화는 구분하지 않습니다.
 */
function keysOf(entry: ScanHistoryEntry): {
  fingerprints: Set<string>;
  issues: Set<string> | null;
} {
  return {
    fingerprints: new Set(entry.fingerprints),
    issues: entry.issueKeys?.length ? new Set(entry.issueKeys) : null,
  };
}

/**
 * 지금 결과와 과거 검사 하나를 비교합니다.
 * `history`는 최신순으로 정렬된 전체 기록이며, 재발 판정에 사용합니다.
 */
export function compareWithScan(
  current: Finding[],
  previous: ScanHistoryEntry | undefined,
  history: ScanHistoryEntry[] = [],
): ScanComparison {
  if (!previous)
    return { added: [...current], unchanged: [], moved: [], resolved: [], recurring: [] };
  const { fingerprints: previousPrints, issues: previousIssues } = keysOf(previous);
  const currentIssues = new Set(current.map(issueKey));
  const recurringSet = findRecurring(current, history);

  const unchanged: Finding[] = [];
  const moved: Finding[] = [];
  const added: Finding[] = [];
  for (const finding of current) {
    if (previousPrints.has(finding.fingerprint)) unchanged.push(finding);
    else if (previousIssues?.has(issueKey(finding))) moved.push(finding);
    else added.push(finding);
  }

  // 해결 판정도 문제 열쇠 기준으로 합니다. 위치만 바뀐 문제를 "해결됨"으로 세지 않기 위해서입니다.
  const resolved = previousIssues
    ? [...previousIssues].filter((key) => !currentIssues.has(key))
    : previous.fingerprints.filter(
        (print) => !current.some((finding) => finding.fingerprint === print),
      );

  return {
    added,
    unchanged,
    moved,
    resolved,
    recurring: current.filter((finding) => recurringSet.has(issueKey(finding))),
  };
}

/**
 * 지금 존재하는 문제 가운데, 과거 기록에서 "있었다 → 없었다" 구간을 지난 적이 있는 것을 찾습니다.
 * 고쳤다고 생각했던 문제가 되돌아온 경우를 잡아 내기 위한 판정이며, 위치가 바뀌어도 이어서
 * 추적하도록 문제 열쇠 기준으로 계산합니다.
 */
export function findRecurring(current: Finding[], history: ScanHistoryEntry[]): Set<string> {
  const recurring = new Set<string>();
  if (history.length < 2) return recurring;
  const oldestFirst = [...history].sort((left, right) => left.startedAt - right.startedAt);
  const seenBefore = new Set<string>();
  const missedAfterSeen = new Set<string>();
  for (const entry of oldestFirst) {
    // 문제 열쇠가 없는 옛 기록은 지문을 그대로 사용합니다.
    const present = new Set(entry.issueKeys?.length ? entry.issueKeys : entry.fingerprints);
    for (const key of seenBefore) if (!present.has(key)) missedAfterSeen.add(key);
    for (const key of present) seenBefore.add(key);
  }
  for (const finding of current) {
    const key = issueKey(finding);
    if (missedAfterSeen.has(key) && seenBefore.has(key)) recurring.add(key);
    else if (missedAfterSeen.has(finding.fingerprint) && seenBefore.has(finding.fingerprint))
      recurring.add(key);
  }
  return recurring;
}

export interface ScoreTrendPoint {
  startedAt: number;
  score: number | null;
}

/** 그래프로 그릴 점수 변화를 오래된 순서로 돌려줍니다. */
export function scoreTrend(history: ScanHistoryEntry[], limit = 12): ScoreTrendPoint[] {
  return [...history]
    .sort((left, right) => left.startedAt - right.startedAt)
    .slice(-limit)
    .map((entry) => ({ startedAt: entry.startedAt, score: entry.score }));
}
