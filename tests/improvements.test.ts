import { describe, expect, it } from 'vitest';
import { analyzeJavaScriptAst } from '../src/analyzers/javascriptAst';
import { analyzeDomDeep } from '../src/analyzers/dom';
import { analyzeNetworkRecord } from '../src/analyzers/network';
import { calculateHealth } from '../src/core/health';
import { createFinding } from '../src/core/findings';
import { applyScanPreset, defaultRuleSettings, visibleFindings } from '../src/core/settings';
import { reportHtml, reportMarkdown, reportSarif } from '../src/reporting/export';
import type { NetworkRecord, ScanState } from '../src/types/finding';

function state(): ScanState {
  return {
    tabId: 1,
    targetUrl: 'https://example.test',
    origin: 'https://example.test',
    phase: 'Completed',
    findings: [],
    networkRecords: [],
    metrics: { pagesScanned: 1, httpRequests: 0, errors: 0, warnings: 0 },
    analyzerErrors: [],
  };
}

describe('requested improvements', () => {
  it('does not show a health score before data and uses bounded deductions', () => {
    expect(calculateHealth(undefined, []).score).toBeNull();
    const finding = createFinding({
      ruleId: 'test.high',
      title: 'Test',
      description: 'Test',
      whyItMatters: 'Test',
      category: 'Errors',
      severity: 'High',
      confidence: 'Confirmed',
      url: 'https://example.test',
      origin: 'https://example.test',
      evidence: { summary: 'Test' },
      recommendation: 'Fix',
      references: [],
    });
    const health = calculateHealth(state(), [finding]);
    expect(health.score).toBe(88);
    expect(health.deductionsByCategory).toEqual({ Errors: 12 });
  });

  it('applies bounded quick, standard, and thorough scan presets', () => {
    const quick = applyScanPreset(defaultRuleSettings, 'quick');
    const thorough = applyScanPreset(defaultRuleSettings, 'thorough');
    expect(quick.scanPreset).toBe('quick');
    expect(quick.domTimeBudgetMs).toBeLessThan(defaultRuleSettings.domTimeBudgetMs);
    expect(thorough.scanPreset).toBe('thorough');
    expect(thorough.maxDomNodes).toBeGreaterThan(defaultRuleSettings.maxDomNodes);
  });

  it('traces AST source-to-sink flows and recognizes a sanitizer', () => {
    expect(
      analyzeJavaScriptAst(
        'const input = location.search; target.innerHTML = input;',
        'app.js',
        'https://example.test',
      ).some((finding) => finding.ruleId === 'javascript.ast-source-sink'),
    ).toBe(true);
    expect(
      analyzeJavaScriptAst(
        'const input = location.search; target.innerHTML = DOMPurify.sanitize(input);',
        'app.js',
        'https://example.test',
      ),
    ).toHaveLength(0);
  });

  it('aggregates an open shadow root within the configured budget', () => {
    document.body.innerHTML = '<main id="host"></main>';
    const host = document.querySelector('#host')!;
    host.attachShadow({ mode: 'open' }).innerHTML = '<button></button>';
    const result = analyzeDomDeep(document, 'https://example.test', defaultRuleSettings);
    expect(result.shadowRoots).toBe(1);
    expect(result.findings.some((finding) => finding.ruleId === 'a11y.button-name')).toBe(true);
  });

  it('applies custom thresholds, suppressions, baselines, and SARIF export', () => {
    const record: NetworkRecord = {
      requestId: '1',
      url: 'https://example.test/app.js',
      method: 'GET',
      status: 200,
      statusText: 'OK',
      mimeType: 'application/javascript',
      startedAt: 1,
      duration: 300,
      transferSize: 20_000,
      resourceSize: 20_000,
      fromCache: false,
      requestHeaders: {},
      responseHeaders: {},
    };
    const settings = { ...defaultRuleSettings, slowRequestMs: 200, largeScriptBytes: 10_000 };
    const findings = analyzeNetworkRecord(record, 'https://example.test', [], settings);
    expect(findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining(['network.slow', 'network.large-resource']),
    );
    expect(
      visibleFindings(findings, {
        ...settings,
        suppressedRuleIds: ['network.slow'],
        baselineFingerprints: [
          findings.find((finding) => finding.ruleId === 'network.large-resource')!.fingerprint,
        ],
      }),
    ).toHaveLength(0);
    const scan = state();
    scan.findings = findings;
    expect(JSON.parse(reportSarif(scan)).version).toBe('2.1.0');
  });

  it('puts plain-language summaries and baseline changes at the top of reports', () => {
    const finding = createFinding({
      ruleId: 'errors.runtime',
      title: 'Runtime error',
      description: 'Error',
      whyItMatters: 'Broken screen',
      category: 'Errors',
      severity: 'High',
      confidence: 'Confirmed',
      url: 'https://example.test',
      origin: 'https://example.test',
      evidence: { summary: 'Observed error' },
      recommendation: 'Handle it',
      references: [],
    });
    const scan = state();
    scan.findings = [finding];
    const options = {
      ...defaultRuleSettings,
      baselineFingerprints: [finding.fingerprint, 'resolved-fingerprint'],
    };
    const markdown = reportMarkdown(scan, options);
    const html = reportHtml(scan, options);
    expect(markdown).toContain('사이트 건강 점수');
    expect(markdown).toContain('해결된 문제: 1건');
    expect(markdown).toContain('기존 문제: 1건');
    expect(html).toContain('우선 조치 사항');
    expect(html).toContain('공식 보안 인증');
  });
});
