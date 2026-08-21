import type { Confidence, Finding, FindingCategory, ScanState, Severity } from '../types/finding';
import { severities } from '../types/finding';

export interface HealthFactor {
  /** 감점 묶음의 대표 규칙 식별자 */
  ruleId: string;
  category: FindingCategory;
  severity: Severity;
  confidence: Confidence;
  /** 이 규칙이 관찰된 위치 수 */
  count: number;
  /** 100점 기준으로 환산한 감점 */
  deduction: number;
}

export interface HealthResult {
  score: number | null;
  label: string;
  deductions: number;
  deductionsByCategory: Partial<Record<FindingCategory, number>>;
  /** 점수에 실제로 영향을 준 규칙 묶음 수 */
  contributingRules: number;
  /** 감점이 큰 순서대로 정리한 원인. 사용자가 무엇부터 고쳐야 할지 알려 줍니다. */
  topFactors: HealthFactor[];
}

/**
 * 영향의 크기입니다. 한 규칙이 여러 번 위반되어도 "고쳐야 할 일"은 하나이므로,
 * 가중치는 규칙 묶음 단위로 적용하고 건수는 아래 volumeFactor로만 반영합니다.
 */
const severityWeight: Record<Severity, number> = {
  Critical: 40,
  High: 20,
  Medium: 8,
  Low: 2.5,
  Info: 0,
};

/** 근거의 확실성입니다. 공격을 시도하지 않고 관찰만 한 항목은 점수에 적게 반영합니다. */
const confidenceWeight: Record<Confidence, number> = {
  Confirmed: 1,
  Likely: 0.7,
  Potential: 0.35,
};

/**
 * 감점 합계를 0~100으로 변환할 때 쓰는 감쇠 상수입니다.
 * 문제가 늘어나면 점수는 계속 내려가지만 0에 서서히 접근하므로,
 * 문제가 많은 사이트끼리도 서로 구분되고 개선 효과가 항상 점수에 나타납니다.
 */
const decayConstant = 100;

/** 점수에 원인으로 표시할 최대 항목 수 */
const maxReportedFactors = 5;

/**
 * `headers.missing.content-security-policy`처럼 접두사를 공유하는 규칙은 하나의 조치로 해결되므로
 * 같은 묶음으로 계산합니다. 두 마디짜리 규칙 식별자는 그대로 사용합니다.
 */
export function ruleFamily(ruleId: string): string {
  const parts = ruleId.split('.');
  return parts.length > 2 ? parts.slice(0, 2).join('.') : ruleId;
}

/**
 * 같은 문제가 여러 번 나오면 점수를 더 깎되, 선형이 아니라 완만하게 늘어납니다.
 * 1건 1.00배 · 10건 1.50배 · 100건 이상 2.00배.
 */
export function volumeFactor(count: number): number {
  return 1 + Math.min(1, Math.log10(Math.max(1, count)) / 2);
}

interface RuleGroup {
  ruleId: string;
  category: FindingCategory;
  severity: Severity;
  confidence: Confidence;
  locations: Set<string>;
  /** 요약 항목이 알려 준 실제 전체 건수 */
  reportedTotal: number;
  raw: number;
}

function moreSevere(left: Severity, right: Severity): Severity {
  return severities.indexOf(left) <= severities.indexOf(right) ? left : right;
}

function moreCertain(left: Confidence, right: Confidence): Confidence {
  return confidenceWeight[left] >= confidenceWeight[right] ? left : right;
}

function groupFindings(findings: Finding[]): RuleGroup[] {
  const groups = new Map<string, RuleGroup>();
  for (const finding of findings) {
    const key = ruleFamily(finding.ruleId);
    const group = groups.get(key) ?? {
      ruleId: key,
      category: finding.category,
      severity: finding.severity,
      confidence: finding.confidence,
      locations: new Set<string>(),
      reportedTotal: 0,
      raw: 0,
    };
    group.severity = moreSevere(group.severity, finding.severity);
    group.confidence = moreCertain(group.confidence, finding.confidence);
    // fingerprint는 규칙·주소·위치·근거 요약을 합친 값이라 "서로 다른 발생 한 건"을 정확히 나타냅니다.
    group.locations.add(finding.fingerprint);
    // 화면 분석기가 상한을 적용하면서 남긴 실제 전체 건수를 우선합니다.
    const aggregated = finding.evidence.metadata?.totalOccurrences;
    if (typeof aggregated === 'number' && Number.isFinite(aggregated))
      group.reportedTotal = Math.max(group.reportedTotal, aggregated);
    groups.set(key, group);
  }
  for (const group of groups.values())
    group.raw =
      severityWeight[group.severity] *
      confidenceWeight[group.confidence] *
      volumeFactor(Math.max(group.locations.size, group.reportedTotal));
  return [...groups.values()].filter((group) => group.raw > 0);
}

export function calculateHealth(state: ScanState | undefined, findings: Finding[]): HealthResult {
  if (!state || (state.metrics.pagesScanned === 0 && state.metrics.httpRequests === 0))
    return {
      score: null,
      label: '검사 전',
      deductions: 0,
      deductionsByCategory: {},
      contributingRules: 0,
      topFactors: [],
    };
  const groups = groupFindings(findings);
  const raw = groups.reduce((total, group) => total + group.raw, 0);
  const deductions = Math.round(100 * (1 - Math.exp(-raw / decayConstant)));
  const score = 100 - deductions;
  // 전체 감점을 규칙별 기여도에 비례해 나눠, 화면에 표시되는 원인의 합이 실제 감점과 맞도록 합니다.
  const share = (groupRaw: number): number => (raw > 0 ? (groupRaw / raw) * deductions : 0);
  const byCategory = new Map<FindingCategory, number>();
  for (const group of groups)
    byCategory.set(group.category, (byCategory.get(group.category) ?? 0) + share(group.raw));
  return {
    score,
    deductions,
    deductionsByCategory: Object.fromEntries(
      [...byCategory]
        .map(([category, value]) => [category, Math.round(value)] as const)
        .filter(([, value]) => value > 0)
        .sort(([, left], [, right]) => right - left),
    ) as Partial<Record<FindingCategory, number>>,
    contributingRules: groups.length,
    topFactors: [...groups]
      .sort((left, right) => right.raw - left.raw)
      .slice(0, maxReportedFactors)
      .map((group) => ({
        ruleId: group.ruleId,
        category: group.category,
        severity: group.severity,
        confidence: group.confidence,
        count: Math.max(group.locations.size, group.reportedTotal),
        deduction: Math.round(share(group.raw) * 10) / 10,
      }))
      .filter((factor) => factor.deduction > 0),
    label: score >= 90 ? '양호' : score >= 75 ? '주의' : score >= 50 ? '개선 필요' : '위험',
  };
}
