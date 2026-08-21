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

/**
 * 숫자 설정의 허용 범위. 화면의 입력 검증과 normalizeRuleSettings가 같은 값을 쓰도록 한곳에 둡니다.
 */
export const ruleSettingLimits = {
  slowRequestMs: { min: 100, max: 60_000 },
  verySlowRequestMs: { min: 100, max: 120_000 },
  largeScriptBytes: { min: 10_000, max: 100_000_000 },
  largeImageBytes: { min: 10_000, max: 100_000_000 },
  largeOtherBytes: { min: 10_000, max: 100_000_000 },
  maxDomNodes: { min: 1_000, max: 200_000 },
  maxDomDepth: { min: 10, max: 500 },
  maxShadowRoots: { min: 0, max: 1_000 },
  maxSameOriginFrames: { min: 0, max: 100 },
  domTimeBudgetMs: { min: 100, max: 10_000 },
} as const satisfies Record<string, { min: number; max: number }>;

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
    slowRequestMs: clamp(
      merged.slowRequestMs,
      ruleSettingLimits.slowRequestMs.min,
      ruleSettingLimits.slowRequestMs.max,
    ),
    verySlowRequestMs: clamp(
      merged.verySlowRequestMs,
      Math.max(ruleSettingLimits.verySlowRequestMs.min, merged.slowRequestMs),
      ruleSettingLimits.verySlowRequestMs.max,
    ),
    largeScriptBytes: clamp(
      merged.largeScriptBytes,
      ruleSettingLimits.largeScriptBytes.min,
      ruleSettingLimits.largeScriptBytes.max,
    ),
    largeImageBytes: clamp(
      merged.largeImageBytes,
      ruleSettingLimits.largeImageBytes.min,
      ruleSettingLimits.largeImageBytes.max,
    ),
    largeOtherBytes: clamp(
      merged.largeOtherBytes,
      ruleSettingLimits.largeOtherBytes.min,
      ruleSettingLimits.largeOtherBytes.max,
    ),
    maxDomNodes: clamp(
      merged.maxDomNodes,
      ruleSettingLimits.maxDomNodes.min,
      ruleSettingLimits.maxDomNodes.max,
    ),
    maxDomDepth: clamp(
      merged.maxDomDepth,
      ruleSettingLimits.maxDomDepth.min,
      ruleSettingLimits.maxDomDepth.max,
    ),
    maxShadowRoots: clamp(
      merged.maxShadowRoots,
      ruleSettingLimits.maxShadowRoots.min,
      ruleSettingLimits.maxShadowRoots.max,
    ),
    maxSameOriginFrames: clamp(
      merged.maxSameOriginFrames,
      ruleSettingLimits.maxSameOriginFrames.min,
      ruleSettingLimits.maxSameOriginFrames.max,
    ),
    domTimeBudgetMs: clamp(
      merged.domTimeBudgetMs,
      ruleSettingLimits.domTimeBudgetMs.min,
      ruleSettingLimits.domTimeBudgetMs.max,
    ),
    suppressedRuleIds: [...new Set(merged.suppressedRuleIds)].slice(0, 500),
    baselineFingerprints: [...new Set(merged.baselineFingerprints)].slice(0, 50_000),
  };
}
