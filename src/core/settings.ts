import type { Finding, RuleSettings, ScanPreset } from '../types/finding';

export const defaultRuleSettings: RuleSettings = {
  scanPreset: 'standard',
  slowRequestMs: 2_000,
  verySlowRequestMs: 5_000,
  largeScriptBytes: 500_000,
  largeImageBytes: 1_000_000,
  largeOtherBytes: 2_000_000,
  maxDomNodes: 25_000,
  maxDomDepth: 80,
  maxShadowRoots: 100,
  maxSameOriginFrames: 20,
  domTimeBudgetMs: 1_500,
  suppressedRuleIds: [],
  baselineFingerprints: [],
};

const presetBudgets: Record<
  ScanPreset,
  Pick<
    RuleSettings,
    'maxDomNodes' | 'maxDomDepth' | 'maxShadowRoots' | 'maxSameOriginFrames' | 'domTimeBudgetMs'
  >
> = {
  quick: {
    maxDomNodes: 10_000,
    maxDomDepth: 50,
    maxShadowRoots: 30,
    maxSameOriginFrames: 5,
    domTimeBudgetMs: 700,
  },
  standard: {
    maxDomNodes: 25_000,
    maxDomDepth: 80,
    maxShadowRoots: 100,
    maxSameOriginFrames: 20,
    domTimeBudgetMs: 1_500,
  },
  thorough: {
    maxDomNodes: 75_000,
    maxDomDepth: 160,
    maxShadowRoots: 300,
    maxSameOriginFrames: 50,
    domTimeBudgetMs: 4_000,
  },
};

export function applyScanPreset(settings: RuleSettings, preset: ScanPreset): RuleSettings {
  return normalizeRuleSettings({ ...settings, ...presetBudgets[preset], scanPreset: preset });
}

export function visibleFindings(findings: Finding[], settings: RuleSettings): Finding[] {
  const suppressed = new Set(settings.suppressedRuleIds);
  const baseline = new Set(settings.baselineFingerprints);
  return findings.filter(
    (finding) => !suppressed.has(finding.ruleId) && !baseline.has(finding.fingerprint),
  );
}

export function normalizeRuleSettings(value?: Partial<RuleSettings>): RuleSettings {
  const merged = { ...defaultRuleSettings, ...value };
  const clamp = (input: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, Number.isFinite(input) ? input : min));
  return {
    ...merged,
    scanPreset: ['quick', 'standard', 'thorough'].includes(merged.scanPreset)
      ? merged.scanPreset
      : 'standard',
    slowRequestMs: clamp(merged.slowRequestMs, 100, 60_000),
    verySlowRequestMs: clamp(merged.verySlowRequestMs, merged.slowRequestMs, 120_000),
    largeScriptBytes: clamp(merged.largeScriptBytes, 10_000, 100_000_000),
    largeImageBytes: clamp(merged.largeImageBytes, 10_000, 100_000_000),
    largeOtherBytes: clamp(merged.largeOtherBytes, 10_000, 100_000_000),
    maxDomNodes: clamp(merged.maxDomNodes, 1_000, 200_000),
    maxDomDepth: clamp(merged.maxDomDepth, 10, 500),
    maxShadowRoots: clamp(merged.maxShadowRoots, 0, 1_000),
    maxSameOriginFrames: clamp(merged.maxSameOriginFrames, 0, 100),
    domTimeBudgetMs: clamp(merged.domTimeBudgetMs, 100, 10_000),
    suppressedRuleIds: [...new Set(merged.suppressedRuleIds)].slice(0, 500),
    baselineFingerprints: [...new Set(merged.baselineFingerprints)].slice(0, 50_000),
  };
}
