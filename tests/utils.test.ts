import { describe, expect, it } from 'vitest';
import { createFinding, mergeFindings } from '../src/core/findings';
import { fingerprint } from '../src/utils/fingerprint';
import { redactHeaders, redactUrl, redactValue } from '../src/utils/redact';
import { isDangerousNavigation, normalizeUrl, sameOrigin } from '../src/utils/url';
import { isRuntimeMessage } from '../src/messaging/validation';

describe('core utilities', () => {
  it('creates stable fingerprints', () => {
    expect(fingerprint(['rule', 'https://example.test'])).toBe(
      fingerprint(['rule', 'https://example.test']),
    );
    expect(fingerprint(['rule', 'a'])).not.toBe(fingerprint(['rule', 'b']));
  });
  it('normalizes URLs and removes tracking parameters', () => {
    expect(normalizeUrl('/path/?b=2&utm_source=x&a=1#part', 'https://example.test')).toBe(
      'https://example.test/path?a=1&b=2',
    );
    expect(sameOrigin('/ok', 'https://example.test')).toBe(true);
    expect(sameOrigin('https://evil.test', 'https://example.test')).toBe(false);
  });
  it('excludes dangerous crawler navigation with context', () => {
    expect(isDangerousNavigation('https://example.test/account/delete')).toBe(true);
    expect(isDangerousNavigation('/action', 'Unsubscribe now')).toBe(true);
    expect(isDangerousNavigation('/member/탈퇴')).toBe(true);
    expect(isDangerousNavigation('/action', '결제 승인')).toBe(true);
    expect(isDangerousNavigation('/products', 'Browse products')).toBe(false);
  });
  it('redacts secrets in headers, URLs, and values', () => {
    expect(redactHeaders({ Authorization: 'Bearer secret', Accept: 'text/html' })).toEqual({
      Authorization: '<redacted>',
      Accept: 'text/html',
    });
    expect(redactUrl('https://example.test/?token=secret&q=ok')).toContain('token=%3Credacted%3E');
    expect(redactValue('Bearer abc.def')).toBe('Bearer <redacted>');
  });
  it('deduplicates findings and counts occurrences', () => {
    const input = {
      ruleId: 'test.rule',
      title: 'Test',
      description: 'Description',
      whyItMatters: 'Reason',
      category: 'DOM' as const,
      severity: 'Low' as const,
      confidence: 'Confirmed' as const,
      url: 'https://example.test',
      origin: 'https://example.test',
      evidence: { summary: 'same' },
      recommendation: 'Fix it',
      references: [],
    };
    const finding = createFinding(input);
    const merged = mergeFindings([finding], [createFinding(input)]);
    expect(merged).toHaveLength(1);
    expect(merged[0].occurrences).toBe(2);
  });
  it('rejects malformed or oversized runtime result messages', () => {
    expect(
      isRuntimeMessage({
        type: 'CONTENT_RESULTS',
        url: 'https://example.test',
        findings: [{}],
        metrics: {},
        analyzerErrors: [],
      }),
    ).toBe(false);
    expect(
      isRuntimeMessage({
        type: 'START_CRAWL',
        tabId: 1,
        url: 'https://example.test',
        maxPages: '30',
        maxDepth: 2,
      }),
    ).toBe(false);
  });
});
