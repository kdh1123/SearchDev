import type { Confidence, Finding, FindingCategory, Severity } from '../types/finding';
import { severities } from '../types/finding';
import { localizeFinding } from '../ui/korean';

export type FindingStatus = Finding['status'];
export type BaselineFilter = 'All' | 'new' | 'existing';
export type FindingSort = 'severity' | 'newest' | 'category' | 'occurrences';

export interface FindingFilterState {
  query: string;
  severity: Severity | 'All';
  confidence: Confidence | 'All';
  category: FindingCategory | 'All';
  status: FindingStatus | 'All';
  baseline: BaselineFilter;
}

export type FacetKey = Exclude<keyof FindingFilterState, 'query'>;

export const emptyFilterState: FindingFilterState = {
  query: '',
  severity: 'All',
  confidence: 'All',
  category: 'All',
  status: 'All',
  baseline: 'All',
};

export function isFilterActive(state: FindingFilterState): boolean {
  return (Object.keys(state) as Array<keyof FindingFilterState>).some((key) =>
    key === 'query' ? Boolean(state.query.trim()) : state[key] !== 'All',
  );
}

/**
 * 검색 대상 텍스트. 쉬운 말 번역과 기술 정보를 모두 포함해 두 사용자층 모두 원하는 항목을 찾습니다.
 * 결과가 수천 건일 때 매 입력마다 다시 만들지 않도록 발견 사항 객체별로 캐시합니다.
 */
const searchCache = new WeakMap<Finding, string>();

export function searchableText(finding: Finding): string {
  const cached = searchCache.get(finding);
  if (cached !== undefined) return cached;
  const shown = localizeFinding(finding);
  const text = [
    shown.title,
    shown.description,
    shown.recommendation,
    finding.title,
    finding.evidence.summary,
    finding.url,
    finding.ruleId,
    finding.selector ?? '',
    finding.sourceFile ?? '',
  ]
    .join(' ')
    .toLowerCase();
  searchCache.set(finding, text);
  return text;
}

export interface FilterContext {
  baseline: ReadonlySet<string>;
}

function matchesFacet(
  finding: Finding,
  facet: FacetKey,
  value: FindingFilterState[FacetKey],
  context: FilterContext,
): boolean {
  if (value === 'All') return true;
  if (facet === 'baseline')
    return value === 'new'
      ? !context.baseline.has(finding.fingerprint)
      : context.baseline.has(finding.fingerprint);
  return finding[facet as 'severity' | 'confidence' | 'category' | 'status'] === value;
}

const facetKeys: FacetKey[] = ['severity', 'confidence', 'category', 'status', 'baseline'];

function matchesQuery(finding: Finding, query: string): boolean {
  return !query || searchableText(finding).includes(query);
}

export function filterFindings(
  findings: Finding[],
  state: FindingFilterState,
  context: FilterContext,
): Finding[] {
  const query = state.query.trim().toLowerCase();
  return findings.filter(
    (finding) =>
      matchesQuery(finding, query) &&
      facetKeys.every((facet) => matchesFacet(finding, facet, state[facet], context)),
  );
}

/**
 * 각 필터 선택지가 몇 건을 남기는지 셉니다. 세는 대상은 "자기 자신을 제외한 나머지 필터를 적용한
 * 결과"이므로, 선택지 옆의 숫자가 "이걸 고르면 보게 될 개수"와 정확히 일치합니다.
 */
export function facetCounts<V extends FindingFilterState[FacetKey]>(
  findings: Finding[],
  state: FindingFilterState,
  context: FilterContext,
  facet: FacetKey,
  values: readonly V[],
): Map<V, number> {
  const query = state.query.trim().toLowerCase();
  const base = findings.filter(
    (finding) =>
      matchesQuery(finding, query) &&
      facetKeys
        .filter((key) => key !== facet)
        .every((key) => matchesFacet(finding, key, state[key], context)),
  );
  const counts = new Map<V, number>();
  for (const value of values)
    counts.set(
      value,
      base.filter((finding) => matchesFacet(finding, facet, value, context)).length,
    );
  return counts;
}

const severityRank = new Map(severities.map((value, index) => [value, index]));

export function severityIndex(severity: Severity): number {
  return severityRank.get(severity) ?? severities.length;
}

export function sortFindings(findings: Finding[], sort: FindingSort): Finding[] {
  const sorted = [...findings];
  if (sort === 'newest') sorted.sort((left, right) => right.timestamp - left.timestamp);
  else if (sort === 'occurrences')
    sorted.sort(
      (left, right) =>
        right.occurrences - left.occurrences ||
        severityIndex(left.severity) - severityIndex(right.severity),
    );
  else if (sort === 'category')
    sorted.sort(
      (left, right) =>
        left.category.localeCompare(right.category) ||
        severityIndex(left.severity) - severityIndex(right.severity),
    );
  else
    sorted.sort(
      (left, right) =>
        severityIndex(left.severity) - severityIndex(right.severity) ||
        right.occurrences - left.occurrences,
    );
  return sorted;
}

export interface FindingGroup {
  key: string;
  label: string;
  findings: Finding[];
  worstSeverity: Severity;
}

/** 같은 규칙이나 같은 주소끼리 묶어 목록이 길어져도 구조를 잃지 않게 합니다. */
export function groupFindings(
  findings: Finding[],
  grouping: 'none' | 'rule' | 'url',
): FindingGroup[] {
  if (grouping === 'none')
    return findings.length
      ? [{ key: 'all', label: '전체', findings, worstSeverity: findings[0].severity }]
      : [];
  const groups = new Map<string, Finding[]>();
  for (const finding of findings) {
    const key = grouping === 'rule' ? finding.ruleId : finding.url;
    const bucket = groups.get(key);
    if (bucket) bucket.push(finding);
    else groups.set(key, [finding]);
  }
  return [...groups]
    .map(([key, items]) => {
      const ordered = sortFindings(items, 'severity');
      return {
        key,
        label: grouping === 'rule' ? localizeFinding(ordered[0]).title : key,
        findings: ordered,
        worstSeverity: ordered[0].severity,
      };
    })
    .sort(
      (left, right) =>
        severityIndex(left.worstSeverity) - severityIndex(right.worstSeverity) ||
        right.findings.length - left.findings.length,
    );
}
