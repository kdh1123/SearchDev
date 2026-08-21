import { describe, expect, it } from 'vitest';
import { calculateHealth, ruleFamily, volumeFactor } from '../src/core/health';
import { createFinding } from '../src/core/findings';
import type {
  Confidence,
  Finding,
  FindingCategory,
  ScanState,
  Severity,
} from '../src/types/finding';

function scanState(): ScanState {
  return {
    tabId: 1,
    targetUrl: 'https://example.test',
    origin: 'https://example.test',
    phase: 'Completed',
    findings: [],
    networkRecords: [],
    metrics: { pagesScanned: 1, httpRequests: 40, errors: 0, warnings: 0 },
    analyzerErrors: [],
  };
}

interface Spec {
  ruleId: string;
  category: FindingCategory;
  severity: Severity;
  confidence: Confidence;
  count: number;
}

/** 규칙별로 서로 다른 위치를 가진 발견 항목을 만들어 실제 검사 결과와 비슷한 입력을 구성합니다. */
function findingsFor(specs: Spec[]): Finding[] {
  return specs.flatMap((spec) =>
    Array.from({ length: spec.count }, (_, index) =>
      createFinding({
        ruleId: spec.ruleId,
        title: spec.ruleId,
        description: 'description',
        whyItMatters: 'why',
        category: spec.category,
        severity: spec.severity,
        confidence: spec.confidence,
        url: 'https://example.test/page',
        origin: 'https://example.test',
        selector: `#item-${index}`,
        evidence: { summary: `occurrence ${index}` },
        recommendation: 'fix',
        references: [],
      }),
    ),
  );
}

function score(specs: Spec[]): number {
  return calculateHealth(scanState(), findingsFor(specs)).score ?? -1;
}

const missingHeaders: Spec[] = [
  {
    ruleId: 'headers.missing.content-security-policy',
    category: 'Security',
    severity: 'Medium',
    confidence: 'Likely',
    count: 1,
  },
  {
    ruleId: 'headers.missing.strict-transport-security',
    category: 'Security',
    severity: 'Medium',
    confidence: 'Likely',
    count: 1,
  },
  {
    ruleId: 'headers.missing.referrer-policy',
    category: 'Security',
    severity: 'Low',
    confidence: 'Likely',
    count: 1,
  },
  {
    ruleId: 'headers.missing.permissions-policy',
    category: 'Security',
    severity: 'Low',
    confidence: 'Likely',
    count: 1,
  },
  {
    ruleId: 'headers.missing.x-content-type-options',
    category: 'Security',
    severity: 'Low',
    confidence: 'Likely',
    count: 1,
  },
];

const wellBuiltSite: Spec[] = [
  ...missingHeaders,
  {
    ruleId: 'a11y.image-alt',
    category: 'Accessibility',
    severity: 'Low',
    confidence: 'Confirmed',
    count: 3,
  },
  {
    ruleId: 'security.external-resource-sri',
    category: 'Security',
    severity: 'Medium',
    confidence: 'Potential',
    count: 1,
  },
];

const typicalSite: Spec[] = [
  ...wellBuiltSite,
  {
    ruleId: 'a11y.image-alt',
    category: 'Accessibility',
    severity: 'Low',
    confidence: 'Confirmed',
    count: 40,
  },
  {
    ruleId: 'a11y.input-label',
    category: 'Accessibility',
    severity: 'Medium',
    confidence: 'Likely',
    count: 25,
  },
  {
    ruleId: 'network.slow',
    category: 'Performance',
    severity: 'Low',
    confidence: 'Confirmed',
    count: 12,
  },
  {
    ruleId: 'network.duplicate',
    category: 'Performance',
    severity: 'Low',
    confidence: 'Likely',
    count: 5,
  },
  {
    ruleId: 'network.http-error',
    category: 'Network',
    severity: 'Medium',
    confidence: 'Confirmed',
    count: 3,
  },
  {
    ruleId: 'security.inline-handler',
    category: 'Security',
    severity: 'Low',
    confidence: 'Potential',
    count: 20,
  },
  {
    ruleId: 'network.mixed-content',
    category: 'Security',
    severity: 'High',
    confidence: 'Confirmed',
    count: 1,
  },
];

const neglectedSite: Spec[] = [
  ...typicalSite,
  {
    ruleId: 'errors.runtime',
    category: 'Errors',
    severity: 'High',
    confidence: 'Confirmed',
    count: 10,
  },
  {
    ruleId: 'errors.unhandled-rejection',
    category: 'Errors',
    severity: 'High',
    confidence: 'Confirmed',
    count: 6,
  },
  {
    ruleId: 'security.insecure-form-action',
    category: 'Security',
    severity: 'High',
    confidence: 'Confirmed',
    count: 2,
  },
  {
    ruleId: 'javascript.ast-source-sink',
    category: 'JavaScript',
    severity: 'High',
    confidence: 'Likely',
    count: 8,
  },
];

describe('site health score', () => {
  it('has no score before any page or request was observed', () => {
    expect(calculateHealth(undefined, []).score).toBeNull();
    const empty = scanState();
    empty.metrics = { pagesScanned: 0, httpRequests: 0, errors: 0, warnings: 0 };
    expect(calculateHealth(empty, []).score).toBeNull();
  });

  it('gives a clean scan a full score', () => {
    const health = calculateHealth(scanState(), []);
    expect(health.score).toBe(100);
    expect(health.label).toBe('양호');
    expect(health.contributingRules).toBe(0);
  });

  it('separates well-built, typical, and neglected sites instead of collapsing to zero', () => {
    const good = score(wellBuiltSite);
    const typical = score(typicalSite);
    const neglected = score(neglectedSite);
    expect(good).toBeGreaterThanOrEqual(80);
    expect(typical).toBeGreaterThanOrEqual(40);
    expect(typical).toBeLessThan(70);
    expect(neglected).toBeGreaterThan(0);
    expect(neglected).toBeLessThan(typical);
    expect(good).toBeGreaterThan(typical);
  });

  it('never reaches zero from observation-only findings alone', () => {
    const noisy: Spec[] = [
      {
        ruleId: 'security.iframe-sandbox',
        category: 'Security',
        severity: 'Low',
        confidence: 'Potential',
        count: 200,
      },
      {
        ruleId: 'security.blank-opener',
        category: 'Security',
        severity: 'Low',
        confidence: 'Potential',
        count: 200,
      },
      {
        ruleId: 'security.inline-handler',
        category: 'Security',
        severity: 'Low',
        confidence: 'Potential',
        count: 500,
      },
      {
        ruleId: 'javascript.dangerous-sink',
        category: 'JavaScript',
        severity: 'Low',
        confidence: 'Potential',
        count: 90,
      },
    ];
    expect(score(noisy)).toBeGreaterThan(85);
  });

  it('ignores informational findings entirely', () => {
    const info: Spec[] = [
      {
        ruleId: 'network.redirect',
        category: 'Network',
        severity: 'Info',
        confidence: 'Confirmed',
        count: 50,
      },
      {
        ruleId: 'javascript.source-map',
        category: 'JavaScript',
        severity: 'Info',
        confidence: 'Confirmed',
        count: 20,
      },
    ];
    expect(score(info)).toBe(100);
  });

  it('grows the penalty with volume but with diminishing returns', () => {
    const at = (count: number): number =>
      score([
        {
          ruleId: 'errors.runtime',
          category: 'Errors',
          severity: 'High',
          confidence: 'Confirmed',
          count,
        },
      ]);
    const [one, ten, hundred, tenThousand] = [at(1), at(10), at(100), at(10_000)];
    expect(one).toBeGreaterThan(ten);
    expect(ten).toBeGreaterThan(hundred);
    expect(hundred).toBeGreaterThanOrEqual(tenThousand);
    // 1→10건으로 늘 때의 감점이 100→10000건으로 늘 때보다 훨씬 커야 합니다.
    expect(one - ten).toBeGreaterThan(hundred - tenThousand);
    expect(volumeFactor(1)).toBe(1);
    expect(volumeFactor(1_000_000)).toBe(2);
  });

  it('always improves the score when a problem is removed', () => {
    const withMixedContent = score(typicalSite);
    const withoutMixedContent = score(
      typicalSite.filter((spec) => spec.ruleId !== 'network.mixed-content'),
    );
    expect(withoutMixedContent).toBeGreaterThan(withMixedContent);
  });

  it('treats one server configuration task as a single rule family', () => {
    expect(ruleFamily('headers.missing.content-security-policy')).toBe('headers.missing');
    expect(ruleFamily('a11y.image-alt')).toBe('a11y.image-alt');
    const health = calculateHealth(scanState(), findingsFor(missingHeaders));
    expect(health.contributingRules).toBe(1);
    expect(health.topFactors[0].ruleId).toBe('headers.missing');
    expect(health.topFactors[0].count).toBe(missingHeaders.length);
  });

  it('uses the aggregated total when the analyzer capped individual findings', () => {
    const capped = findingsFor([
      {
        ruleId: 'a11y.image-alt',
        category: 'Accessibility',
        severity: 'Low',
        confidence: 'Confirmed',
        count: 2,
      },
    ]);
    capped.push(
      createFinding({
        ruleId: 'a11y.image-alt',
        title: 'aggregate',
        description: 'aggregate',
        whyItMatters: 'why',
        category: 'Accessibility',
        severity: 'Info',
        confidence: 'Confirmed',
        url: 'https://example.test/page',
        origin: 'https://example.test',
        evidence: { summary: 'aggregate', metadata: { aggregated: true, totalOccurrences: 400 } },
        recommendation: 'fix',
        references: [],
      }),
    );
    const health = calculateHealth(scanState(), capped);
    expect(health.topFactors[0].count).toBe(400);
    expect(health.score).toBeLessThan(
      calculateHealth(
        scanState(),
        findingsFor([
          {
            ruleId: 'a11y.image-alt',
            category: 'Accessibility',
            severity: 'Low',
            confidence: 'Confirmed',
            count: 2,
          },
        ]),
      ).score!,
    );
  });

  it('explains the score with per-category and per-rule causes that add up', () => {
    const health = calculateHealth(scanState(), findingsFor(typicalSite));
    const categoryTotal = Object.values(health.deductionsByCategory).reduce(
      (total, value) => total + (value ?? 0),
      0,
    );
    expect(Math.abs(categoryTotal - health.deductions)).toBeLessThanOrEqual(3);
    expect(health.topFactors.length).toBeGreaterThan(0);
    expect(health.topFactors[0].deduction).toBeGreaterThanOrEqual(
      health.topFactors.at(-1)!.deduction,
    );
    expect(health.topFactors[0].ruleId).toBe('network.mixed-content');
  });
});
