import { describe, expect, it } from 'vitest';
import { createFinding } from '../src/core/findings';
import {
  emptyFilterState,
  facetCounts,
  filterFindings,
  groupFindings,
  isFilterActive,
  sortFindings,
} from '../src/core/filters';
import { rateVital, vitalDefinitions, formatVital } from '../src/core/vitals';
import { normalizeUiPreferences, defaultUiPreferences } from '../src/ui/preferences';
import {
  formatBytes,
  formatCount,
  formatDuration,
  resourceKind,
  shortenUrl,
} from '../src/ui/format';
import { benefitText, plainCopyText, technicalCopyText } from '../src/ui/findingText';
import { isRuntimeMessage } from '../src/messaging/validation';
import { ruleSettingLimits, normalizeRuleSettings } from '../src/core/settings';
import { ruleLabelKo } from '../src/ui/korean';
import type { Confidence, Finding, FindingCategory, Severity } from '../src/types/finding';

function finding(
  overrides: Partial<Finding> & { ruleId: string; category: FindingCategory },
): Finding {
  return {
    ...createFinding({
      ruleId: overrides.ruleId,
      title: overrides.title ?? 'Title',
      description: 'description',
      whyItMatters: 'why',
      category: overrides.category,
      severity: (overrides.severity ?? 'Medium') as Severity,
      confidence: (overrides.confidence ?? 'Confirmed') as Confidence,
      url: overrides.url ?? 'https://example.test/page',
      origin: 'https://example.test',
      selector: overrides.selector,
      sourceFile: overrides.sourceFile,
      evidence: overrides.evidence ?? { summary: 'evidence' },
      recommendation: 'fix it',
      references: [],
    }),
    ...overrides,
  };
}

const sample: Finding[] = [
  finding({
    ruleId: 'errors.runtime',
    category: 'Errors',
    severity: 'Critical',
    url: 'https://example.test/a',
  }),
  finding({
    ruleId: 'a11y.image-alt',
    category: 'Accessibility',
    severity: 'Low',
    url: 'https://example.test/a',
  }),
  finding({
    ruleId: 'a11y.image-alt',
    category: 'Accessibility',
    severity: 'Low',
    url: 'https://example.test/b',
    selector: '#other',
    status: 'resolved',
  }),
  finding({
    ruleId: 'network.slow',
    category: 'Performance',
    severity: 'Medium',
    confidence: 'Likely',
    url: 'https://example.test/b',
  }),
];

describe('finding filters', () => {
  const context = { baseline: new Set([sample[1].fingerprint]) };

  it('starts with no active filter', () => {
    expect(isFilterActive(emptyFilterState)).toBe(false);
    expect(filterFindings(sample, emptyFilterState, context)).toHaveLength(sample.length);
  });

  it('filters by severity, category, status, and baseline state', () => {
    expect(
      filterFindings(sample, { ...emptyFilterState, severity: 'Critical' }, context),
    ).toHaveLength(1);
    expect(
      filterFindings(sample, { ...emptyFilterState, category: 'Accessibility' }, context),
    ).toHaveLength(2);
    expect(
      filterFindings(sample, { ...emptyFilterState, status: 'resolved' }, context),
    ).toHaveLength(1);
    // 기준선에 있는 한 건만 "기존 문제"입니다.
    expect(
      filterFindings(sample, { ...emptyFilterState, baseline: 'existing' }, context),
    ).toHaveLength(1);
    expect(filterFindings(sample, { ...emptyFilterState, baseline: 'new' }, context)).toHaveLength(
      3,
    );
  });

  it('searches localized text as well as technical identifiers', () => {
    expect(
      filterFindings(sample, { ...emptyFilterState, query: 'network.slow' }, context),
    ).toHaveLength(1);
    // 쉬운 말 제목으로도 찾을 수 있어야 합니다.
    expect(
      filterFindings(sample, { ...emptyFilterState, query: '이미지' }, context).length,
    ).toBeGreaterThan(0);
  });

  it('reports facet counts that match what selecting the option would show', () => {
    const counts = facetCounts(sample, emptyFilterState, context, 'category', [
      'All',
      'Accessibility',
      'Errors',
    ] as const);
    expect(counts.get('All')).toBe(4);
    expect(counts.get('Accessibility')).toBe(2);
    expect(counts.get('Errors')).toBe(1);
    for (const [value, count] of counts)
      expect(
        filterFindings(sample, { ...emptyFilterState, category: value as never }, context),
      ).toHaveLength(count);
  });

  it('ignores the facet being counted but respects the other filters', () => {
    const state = { ...emptyFilterState, severity: 'Low' as const };
    const counts = facetCounts(sample, state, context, 'category', ['All', 'Errors'] as const);
    expect(counts.get('All')).toBe(2);
    expect(counts.get('Errors')).toBe(0);
  });

  it('sorts by severity, recency, and occurrence count', () => {
    expect(sortFindings(sample, 'severity')[0].severity).toBe('Critical');
    const many = [
      { ...sample[1], occurrences: 9 },
      { ...sample[0], occurrences: 1 },
    ];
    expect(sortFindings(many, 'occurrences')[0].occurrences).toBe(9);
  });

  it('groups by rule and by URL with the worst severity first', () => {
    const byRule = groupFindings(sample, 'rule');
    expect(byRule[0].key).toBe('errors.runtime');
    expect(byRule.find((group) => group.key === 'a11y.image-alt')?.findings).toHaveLength(2);
    const byUrl = groupFindings(sample, 'url');
    expect(byUrl.map((group) => group.key)).toContain('https://example.test/b');
    expect(groupFindings(sample, 'none')).toHaveLength(1);
    expect(groupFindings([], 'none')).toHaveLength(0);
  });
});

describe('core web vitals ratings', () => {
  it('uses the published thresholds for each metric', () => {
    expect(rateVital('lcp', 2_400)).toBe('good');
    expect(rateVital('lcp', 2_500)).toBe('good');
    expect(rateVital('lcp', 3_000)).toBe('needs-improvement');
    expect(rateVital('lcp', 4_100)).toBe('poor');
    expect(rateVital('cls', 0.05)).toBe('good');
    expect(rateVital('cls', 0.3)).toBe('poor');
    expect(rateVital('inp', 199)).toBe('good');
    expect(rateVital('inp', 600)).toBe('poor');
  });

  it('has no rating and an explanation when a value is missing', () => {
    expect(rateVital('inp', undefined)).toBeNull();
    expect(formatVital('inp', undefined)).toBe('측정 안 됨');
    expect(vitalDefinitions.inp.missingReason.length).toBeGreaterThan(10);
  });

  it('formats score metrics without a unit and time metrics in milliseconds', () => {
    expect(formatVital('cls', 0.0421)).toBe('0.042');
    expect(formatVital('lcp', 2500)).toBe('2,500 ms');
  });
});

describe('ui preferences', () => {
  it('falls back to safe defaults for unknown values', () => {
    expect(normalizeUiPreferences(undefined)).toEqual(defaultUiPreferences);
    expect(normalizeUiPreferences({ viewMode: 'nope', theme: 'neon' } as never).viewMode).toBe(
      'simple',
    );
    expect(normalizeUiPreferences({ theme: 'dark' }).theme).toBe('dark');
  });

  it('keeps only well-formed filter presets and bounds their number', () => {
    const preferences = normalizeUiPreferences({
      filterPresets: [
        { id: 'a', name: '중요한 것만', severity: 'High' },
        { id: 'b' },
        ...Array.from({ length: 40 }, (_, index) => ({ id: `x${index}`, name: `preset ${index}` })),
      ],
    } as never);
    expect(preferences.filterPresets.length).toBeLessThanOrEqual(20);
    expect(preferences.filterPresets[0].name).toBe('중요한 것만');
    expect(preferences.filterPresets.every((preset) => preset.name)).toBe(true);
  });
});

describe('display formatting', () => {
  it('formats bytes and durations for people, not machines', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2_048)).toBe('2.0 KB');
    expect(formatBytes(5_242_880)).toBe('5.0 MB');
    expect(formatDuration(0.4)).toBe('1 ms 미만');
    expect(formatDuration(450)).toBe('450 ms');
    expect(formatDuration(2_500)).toBe('2.50초');
    expect(formatDuration(undefined)).toBe('—');
    expect(formatCount(12_345)).toBe('12,345');
  });

  it('shortens long URLs without losing the host', () => {
    const long = `https://example.test/${'segment/'.repeat(30)}end?query=1`;
    const short = shortenUrl(long, 60);
    expect(short.length).toBeLessThanOrEqual(61);
    expect(short).toContain('example.test');
    expect(shortenUrl('https://example.test/a')).toBe('https://example.test/a');
  });

  it('classifies MIME types into plain-language kinds', () => {
    expect(resourceKind('application/javascript')).toBe('스크립트');
    expect(resourceKind('image/png')).toBe('이미지');
    expect(resourceKind('text/html; charset=utf-8')).toBe('문서');
    expect(resourceKind('')).toBe('알 수 없음');
  });
});

describe('copy text separation', () => {
  const item = finding({
    ruleId: 'a11y.image-alt',
    category: 'Accessibility',
    selector: '#hero img',
    sourceFile: 'https://example.test/app.js',
    evidence: { summary: 'img is missing an alt attribute', metadata: { count: 3 } },
  });

  it('keeps technical identifiers out of the plain-language copy', () => {
    const plain = plainCopyText(item);
    expect(plain).not.toContain('a11y.image-alt');
    expect(plain).not.toContain(item.fingerprint);
    expect(plain).toContain('무엇이 문제인가요?');
    expect(plain).toContain('요청할 내용');
  });

  it('includes reproduction details in the technical copy', () => {
    const technical = technicalCopyText(item);
    expect(technical).toContain('ruleId: a11y.image-alt');
    expect(technical).toContain('selector: #hero img');
    expect(technical).toContain('source: https://example.test/app.js');
    expect(technical).toContain('metadata:');
  });

  it('explains the benefit of fixing every category', () => {
    const allCategories: FindingCategory[] = [
      'Errors',
      'Network',
      'DOM',
      'Accessibility',
      'Security',
      'Privacy',
      'Performance',
      'JavaScript',
    ];
    for (const category of allCategories)
      expect(benefitText(finding({ ruleId: 'x.y', category })).length).toBeGreaterThan(10);
  });

  it('labels every rule family used by the analyzers in Korean', () => {
    expect(ruleLabelKo('headers.missing', 'Security')).toBe('보안 응답 설정 누락');
    expect(ruleLabelKo('a11y.image-alt', 'Accessibility')).toBe('이미지 대체 문구 없음');
    // 알려지지 않은 규칙도 분야 이름으로 대체되어 빈 값이 나오지 않습니다.
    expect(ruleLabelKo('brand.new-rule', 'Performance')).toBe('성능 항목');
  });
});

describe('finding status message', () => {
  const base = {
    type: 'UPDATE_FINDING_STATUS',
    tabId: 1,
    fingerprints: ['abc123'],
    status: 'acknowledged',
  };

  it('accepts a well-formed status update', () => {
    expect(isRuntimeMessage(base)).toBe(true);
  });

  it('rejects unknown statuses, empty lists, and oversized payloads', () => {
    expect(isRuntimeMessage({ ...base, status: 'wontfix' })).toBe(false);
    expect(isRuntimeMessage({ ...base, fingerprints: [] })).toBe(false);
    expect(isRuntimeMessage({ ...base, fingerprints: [123] })).toBe(false);
    expect(isRuntimeMessage({ ...base, fingerprints: ['x'.repeat(300)] })).toBe(false);
  });

  it('rejects findings carrying an invalid status', () => {
    const valid = finding({ ruleId: 'a.b', category: 'DOM' });
    const message = {
      type: 'CONTENT_RESULTS',
      url: 'https://example.test',
      findings: [{ ...valid, status: 'wontfix' }],
      metrics: { pagesScanned: 1, httpRequests: 0, errors: 0, warnings: 0 },
      analyzerErrors: [],
    };
    expect(isRuntimeMessage(message)).toBe(false);
    expect(isRuntimeMessage({ ...message, findings: [valid] })).toBe(true);
  });
});

describe('rule setting limits', () => {
  it('clamps stored values to the same range the settings form validates', () => {
    for (const [key, limits] of Object.entries(ruleSettingLimits)) {
      const tooLow = normalizeRuleSettings({ [key]: limits.min - 1 } as never);
      const tooHigh = normalizeRuleSettings({ [key]: limits.max + 1 } as never);
      expect(tooLow[key as keyof typeof ruleSettingLimits]).toBeGreaterThanOrEqual(limits.min);
      expect(tooHigh[key as keyof typeof ruleSettingLimits]).toBeLessThanOrEqual(limits.max);
    }
  });
});
