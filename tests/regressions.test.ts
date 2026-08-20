import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeDom, maxFindingsPerRule } from '../src/analyzers/dom';
import { analyzeNetworkRecord } from '../src/analyzers/network';
import { capturePerformance } from '../src/analyzers/performance';
import { crawlSameOrigin } from '../src/crawler/sameOriginCrawler';
import { defaultRuleSettings } from '../src/core/settings';
import { isRuntimeMessage } from '../src/messaging/validation';
import type { NetworkRecord } from '../src/types/finding';

function nested(depth: number): string {
  return '<div>'.repeat(depth) + '</div>'.repeat(depth);
}

const record: NetworkRecord = {
  requestId: '1',
  url: 'https://example.test/api',
  method: 'GET',
  status: 200,
  statusText: 'OK',
  mimeType: 'application/json',
  startedAt: 1,
  duration: 10,
  transferSize: 100,
  resourceSize: 100,
  fromCache: false,
  requestHeaders: {},
  responseHeaders: {},
};

describe('regressions', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reports deep DOM nesting beyond the configured limit', () => {
    document.body.innerHTML = nested(defaultRuleSettings.maxDomDepth + 10);
    const findings = analyzeDom(document, 'https://example.test/page');
    const depth = findings.find((finding) => finding.ruleId === 'performance.dom-depth');
    expect(depth).toBeDefined();
    expect(depth?.evidence.summary).toMatch(/Maximum observed DOM depth: \d+/);
  });

  it('does not report nesting that stays inside the configured limit', () => {
    document.body.innerHTML = nested(5);
    const findings = analyzeDom(document, 'https://example.test/page');
    expect(findings.some((finding) => finding.ruleId === 'performance.dom-depth')).toBe(false);
  });

  it('caps repeated findings per rule and summarizes the remainder', () => {
    const total = maxFindingsPerRule + 12;
    document.body.innerHTML = '<img>'.repeat(total);
    const findings = analyzeDom(document, 'https://example.test/page').filter(
      (finding) => finding.ruleId === 'a11y.image-alt',
    );
    expect(findings).toHaveLength(maxFindingsPerRule + 1);
    const aggregate = findings.find((finding) => finding.evidence.metadata?.aggregated === true);
    expect(aggregate?.evidence.metadata?.totalOccurrences).toBe(total);
    // 요약 항목이 중요도 통계를 부풀리지 않도록 안내 수준으로 유지합니다.
    expect(aggregate?.severity).toBe('Info');
    expect(aggregate?.evidence.summary).toContain(`${total}건`);
  });

  it('resolves resource URLs against the analyzed page, not the parser document', () => {
    const parsed = new DOMParser().parseFromString(
      '<script src="//cdn.test/a.js"></script><link rel="stylesheet" href="/local.css">',
      'text/html',
    );
    const findings = analyzeDom(parsed, 'https://example.test/page');
    const sri = findings.filter((finding) => finding.ruleId === 'security.external-resource-sri');
    expect(sri).toHaveLength(1);
    expect(sri[0].evidence.summary).toContain('https://cdn.test');
  });

  it('treats a form without an action as staying on the current page', () => {
    document.body.innerHTML = '<form></form><form action="http://insecure.test/post"></form>';
    const findings = analyzeDom(document, 'https://example.test/page');
    expect(
      findings.filter((finding) => finding.ruleId === 'security.insecure-form-action'),
    ).toHaveLength(1);
  });

  it('reports duplicate requests from the observed request count', () => {
    expect(
      analyzeNetworkRecord(record, 'https://example.test', { previousRequests: 0 }).some(
        (finding) => finding.ruleId === 'network.duplicate',
      ),
    ).toBe(false);
    expect(
      analyzeNetworkRecord(record, 'https://example.test', { previousRequests: 2 }).some(
        (finding) => finding.ruleId === 'network.duplicate',
      ),
    ).toBe(true);
    expect(
      analyzeNetworkRecord({ ...record, fromCache: true }, 'https://example.test', {
        previousRequests: 2,
      }).some((finding) => finding.ruleId === 'network.duplicate'),
    ).toBe(false);
  });

  it('leaves timings that never happened unmeasured instead of reporting zero', () => {
    vi.stubGlobal('performance', {
      getEntriesByType: (type: string) =>
        type === 'navigation'
          ? [{ responseStart: 120, domContentLoadedEventEnd: 0, loadEventEnd: 0 }]
          : [],
      getEntriesByName: () => [],
      now: () => 0,
    });
    const snapshot = capturePerformance();
    expect(snapshot.ttfb).toBe(120);
    expect(snapshot.domContentLoaded).toBeUndefined();
    expect(snapshot.load).toBeUndefined();
  });

  it('accepts content results whose optional timings were not measured', () => {
    expect(
      isRuntimeMessage({
        type: 'CONTENT_RESULTS',
        url: 'https://example.test',
        findings: [],
        metrics: {
          pagesScanned: 1,
          httpRequests: 0,
          errors: 0,
          warnings: 0,
          navigation: { ttfb: 10, lcp: undefined },
        },
        analyzerErrors: [],
      }),
    ).toBe(true);
  });

  it('explains why the crawler skipped a redirecting or failing page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) =>
        String(input).includes('/gone')
          ? new Response('', { status: 404 })
          : new Response('<a href="/gone">gone</a>', {
              status: 200,
              headers: { 'content-type': 'text/html' },
            }),
      ),
    );
    const result = await crawlSameOrigin('https://example.test/', {
      maxPages: 5,
      maxDepth: 1,
      delayMs: 0,
      signal: new AbortController().signal,
    });
    expect(result.errors.some((error) => error.includes('HTTP 404'))).toBe(true);
  });
});
