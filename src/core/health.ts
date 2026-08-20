import type { Finding, FindingCategory, ScanState, Severity } from '../types/finding';

export interface HealthResult {
  score: number | null;
  label: string;
  deductions: number;
  deductionsByCategory: Partial<Record<FindingCategory, number>>;
}

export function calculateHealth(state: ScanState | undefined, findings: Finding[]): HealthResult {
  if (!state || (state.metrics.pagesScanned === 0 && state.metrics.httpRequests === 0))
    return { score: null, label: '검사 전', deductions: 0, deductionsByCategory: {} };
  const severityWeight: Record<Severity, number> = {
    Critical: 22,
    High: 12,
    Medium: 6,
    Low: 2,
    Info: 0,
  };
  const confidenceWeight = { Confirmed: 1, Likely: 0.75, Potential: 0.4 } as const;
  const byCategory = new Map<FindingCategory, number>();
  const uniqueRules = new Set<string>();
  for (const finding of findings) {
    const key = `${finding.ruleId}:${finding.url}:${finding.selector ?? ''}`;
    if (uniqueRules.has(key)) continue;
    uniqueRules.add(key);
    const penalty = severityWeight[finding.severity] * confidenceWeight[finding.confidence];
    byCategory.set(
      finding.category,
      Math.min(35, (byCategory.get(finding.category) ?? 0) + penalty),
    );
  }
  const deductions = Math.min(100, Math.round([...byCategory.values()].reduce((a, b) => a + b, 0)));
  const score = 100 - deductions;
  const deductionsByCategory = Object.fromEntries(
    [...byCategory].map(([category, value]) => [category, Math.round(value)]),
  ) as Partial<Record<FindingCategory, number>>;
  return {
    score,
    deductions,
    deductionsByCategory,
    label: score >= 90 ? '양호' : score >= 75 ? '주의' : score >= 50 ? '개선 필요' : '위험',
  };
}
