import type { Finding } from '../types/finding';
import type { ScanHistoryEntry } from '../background/historyStore';

export interface ScanComparison {
  /** 비교 대상 검사에는 없었고 지금 있는 문제 */
  added: Finding[];
  /** 비교 대상 검사에 있었고 지금도 있는 문제 */
  unchanged: Finding[];
  /** 비교 대상 검사에는 있었지만 지금은 발견되지 않은 문제의 지문 */
  resolved: string[];
  /**
   * 한 번 사라졌다가 다시 나타난 문제.
   * 지금 존재하고, 더 오래된 검사에도 있었지만, 그 사이 어느 검사에서는 없었던 항목입니다.
   */
  recurring: Finding[];
}

/**
 * 지금 결과와 과거 검사 하나를 비교합니다.
 * `history`는 최신순으로 정렬된 전체 기록이며, 재발 판정에만 사용합니다.
 */
export function compareWithScan(
  current: Finding[],
  previous: ScanHistoryEntry | undefined,
  history: ScanHistoryEntry[] = [],
): ScanComparison {
  if (!previous) return { added: [...current], unchanged: [], resolved: [], recurring: [] };
  const previousSet = new Set(previous.fingerprints);
  const currentSet = new Set(current.map((finding) => finding.fingerprint));
  const recurringSet = findRecurring(currentSet, history);
  return {
    added: current.filter((finding) => !previousSet.has(finding.fingerprint)),
    unchanged: current.filter((finding) => previousSet.has(finding.fingerprint)),
    resolved: previous.fingerprints.filter((fingerprint) => !currentSet.has(fingerprint)),
    recurring: current.filter((finding) => recurringSet.has(finding.fingerprint)),
  };
}

/**
 * 지금 존재하는 지문 가운데, 과거 기록에서 "있었다 → 없었다" 구간을 지난 적이 있는 것을 찾습니다.
 * 고쳤다고 생각했던 문제가 되돌아온 경우를 잡아 내기 위한 판정입니다.
 */
export function findRecurring(
  current: ReadonlySet<string>,
  history: ScanHistoryEntry[],
): Set<string> {
  const recurring = new Set<string>();
  if (history.length < 2) return recurring;
  // 오래된 검사부터 훑으며 각 지문이 사라진 적이 있는지 확인합니다.
  const oldestFirst = [...history].sort((left, right) => left.startedAt - right.startedAt);
  const seenBefore = new Set<string>();
  const missedAfterSeen = new Set<string>();
  for (const entry of oldestFirst) {
    const present = new Set(entry.fingerprints);
    for (const fingerprint of seenBefore)
      if (!present.has(fingerprint)) missedAfterSeen.add(fingerprint);
    for (const fingerprint of present) seenBefore.add(fingerprint);
  }
  for (const fingerprint of current)
    if (missedAfterSeen.has(fingerprint) && seenBefore.has(fingerprint)) recurring.add(fingerprint);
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
