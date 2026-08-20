import { describe, expect, it } from 'vitest';
import { analyzeDom } from '../src/analyzers/dom';
import { analyzeCors, analyzeDocumentHeaders } from '../src/analyzers/headers';
import { analyzeJavaScript } from '../src/analyzers/javascript';
import { analyzeNetworkRecord } from '../src/analyzers/network';
import type { NetworkRecord } from '../src/types/finding';

describe('analyzers', () => {
  it('finds confirmed DOM and accessibility defects', () => {
    document.body.innerHTML =
      '<h1>Title</h1><img src=""><div id="same"></div><span id="same"></span><button></button><input>';
    const findings = analyzeDom(document, 'https://example.test/page');
    expect(findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining([
        'dom.duplicate-id',
        'a11y.image-alt',
        'a11y.button-name',
        'a11y.input-label',
      ]),
    );
    expect(findings.find((finding) => finding.ruleId === 'dom.duplicate-id')?.confidence).toBe(
      'Confirmed',
    );
  });
  it('does not claim JavaScript sink exploitability', () => {
    const findings = analyzeJavaScript(
      'const q=location.search; node.innerHTML=q;',
      'app.js',
      'https://example.test',
    );
    expect(findings[0].title).toContain('Potential');
    expect(findings[0].confidence).toBe('Potential');
    expect(findings[0].evidence.summary).toContain('no exploit');
  });
  it('analyzes missing and permissive headers', () => {
    const missing = analyzeDocumentHeaders({}, 'https://example.test');
    expect(
      missing.some((finding) => finding.ruleId === 'headers.missing.strict-transport-security'),
    ).toBe(true);
    const weak = analyzeDocumentHeaders(
      { 'content-security-policy': "default-src *; script-src 'unsafe-inline'" },
      'https://example.test',
    );
    expect(weak.some((finding) => finding.ruleId === 'headers.weak-csp')).toBe(true);
  });
  it('reports only clearly risky browser-observable CORS combinations', () => {
    expect(analyzeCors({ 'access-control-allow-origin': '*' }, 'https://example.test')).toEqual([]);
    expect(
      analyzeCors(
        {
          'access-control-allow-origin': '*',
          'access-control-allow-credentials': 'true',
        },
        'https://example.test',
      ).some((finding) => finding.ruleId === 'headers.potential-cors'),
    ).toBe(true);
  });
  it('finds HTTP failures, slow and duplicate requests', () => {
    const record: NetworkRecord = {
      requestId: '1',
      url: 'https://example.test/api',
      method: 'GET',
      status: 500,
      statusText: 'Error',
      mimeType: 'application/json',
      startedAt: 1,
      duration: 2500,
      transferSize: 100,
      resourceSize: 100,
      fromCache: false,
      requestHeaders: {},
      responseHeaders: {},
    };
    const findings = analyzeNetworkRecord(record, 'https://example.test', [
      { ...record, requestId: '0' },
    ]);
    expect(findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining(['network.http-error', 'network.slow', 'network.duplicate']),
    );
  });
});
