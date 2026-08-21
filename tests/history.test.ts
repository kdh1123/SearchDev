import { describe, expect, it } from 'vitest';
import {
  applyRetention,
  historyLimits,
  summarizeScan,
  type ScanHistoryEntry,
} from '../src/background/historyStore';
import { compareWithScan, findRecurring, scoreTrend } from '../src/core/history';
import { createFinding } from '../src/core/findings';
import type { Finding, ScanState } from '../src/types/finding';

function finding(ruleId: string, summary: string, severity: Finding['severity'] = 'High'): Finding {
  return createFinding({
    ruleId,
    title: ruleId,
    description: 'description',
    whyItMatters: 'why',
    category: 'Errors',
    severity,
    confidence: 'Confirmed',
    url: 'https://example.test/page',
    origin: 'https://example.test',
    evidence: { summary, snippet: '<div onclick="secret()">', metadata: { token: 'abc' } },
    recommendation: 'fix',
    references: [],
  });
}

function scanState(overrides: Partial<ScanState> = {}): ScanState {
  return {
    tabId: 1,
    targetUrl: 'https://example.test/dashboard?token=%3Credacted%3E',
    origin: 'https://example.test',
    phase: 'Completed',
    findings: [],
    networkRecords: [
      {
        requestId: '1',
        url: 'https://example.test/api',
        method: 'GET',
        status: 200,
        statusText: 'OK',
        mimeType: 'application/json',
        startedAt: 1,
        duration: 10,
        transferSize: 10,
        resourceSize: 10,
        fromCache: false,
        requestHeaders: { authorization: '<redacted>' },
        responseHeaders: { 'set-cookie': '<redacted>' },
      },
    ],
    metrics: {
      pagesScanned: 2,
      httpRequests: 5,
      errors: 1,
      warnings: 1,
      startedAt: 1_000,
      completedAt: 4_000,
    },
    analyzerErrors: [],
    ...overrides,
  };
}

function entry(overrides: Partial<ScanHistoryEntry>): ScanHistoryEntry {
  return {
    id: 'https://example.test 1',
    origin: 'https://example.test',
    targetUrl: 'https://example.test/',
    startedAt: 1,
    completedAt: 2,
    durationMs: 1,
    score: 80,
    label: '주의',
    pagesScanned: 1,
    httpRequests: 0,
    totalFindings: 0,
    severityCounts: {},
    categoryCounts: {},
    fingerprints: [],
    ...overrides,
  };
}

describe('scan history summary', () => {
  const findings = [finding('errors.runtime', 'a'), finding('network.slow', 'b', 'Low')];
  const summary = summarizeScan(scanState(), findings)!;

  it('records only counts, score, and fingerprints', () => {
    expect(summary.totalFindings).toBe(2);
    expect(summary.severityCounts).toEqual({ High: 1, Low: 1 });
    expect(summary.categoryCounts).toEqual({ Errors: 2 });
    expect(summary.fingerprints).toEqual(findings.map((item) => item.fingerprint));
    expect(summary.score).toBeGreaterThan(0);
    expect(summary.durationMs).toBe(3_000);
  });

  it('never carries evidence, snippets, headers, or network records', () => {
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('onclick');
    expect(serialized).not.toContain('authorization');
    expect(serialized).not.toContain('set-cookie');
    expect(serialized).not.toContain('snippet');
    expect(serialized).not.toContain('/api');
    // 대상 주소는 이미 가려진 형태로만 남습니다.
    expect(summary.targetUrl).toContain('%3Credacted%3E');
  });

  it('skips scans that never started or have no origin', () => {
    expect(
      summarizeScan(scanState({ metrics: { ...scanState().metrics, startedAt: undefined } }), []),
    ).toBeNull();
    expect(summarizeScan(scanState({ origin: '' }), [])).toBeNull();
  });

  it('bounds the number of stored fingerprints', () => {
    const many = Array.from({ length: historyLimits.maxFingerprints + 500 }, (_, index) =>
      finding('errors.runtime', `evidence ${index}`),
    );
    expect(summarizeScan(scanState(), many)!.fingerprints.length).toBeLessThanOrEqual(
      historyLimits.maxFingerprints,
    );
  });
});

describe('history retention', () => {
  const now = 1_000_000_000;
  const day = 24 * 60 * 60 * 1_000;

  it('drops entries older than the retention window', () => {
    const entries = [
      entry({ id: 'fresh', startedAt: now - day }),
      entry({ id: 'stale', startedAt: now - 40 * day }),
    ];
    const { keep, drop } = applyRetention(entries, now);
    expect(keep.map((item) => item.id)).toEqual(['fresh']);
    expect(drop.map((item) => item.id)).toEqual(['stale']);
  });

  it('keeps only the most recent scans per origin', () => {
    const entries = Array.from({ length: historyLimits.perOrigin + 6 }, (_, index) =>
      entry({ id: `e${index}`, startedAt: now - index * 1_000 }),
    );
    const { keep, drop } = applyRetention(entries, now);
    expect(keep).toHaveLength(historyLimits.perOrigin);
    expect(drop).toHaveLength(6);
    // 가장 최근 검사가 남아야 합니다.
    expect(keep[0].id).toBe('e0');
  });

  it('counts each origin separately', () => {
    const entries = [
      ...Array.from({ length: 3 }, (_, index) =>
        entry({ id: `a${index}`, origin: 'https://a.test', startedAt: now - index }),
      ),
      ...Array.from({ length: 3 }, (_, index) =>
        entry({ id: `b${index}`, origin: 'https://b.test', startedAt: now - index }),
      ),
    ];
    expect(applyRetention(entries, now).keep).toHaveLength(6);
  });
});

describe('scan comparison', () => {
  const current = [finding('errors.runtime', 'a'), finding('network.slow', 'b')];

  it('treats everything as new when there is nothing to compare against', () => {
    const comparison = compareWithScan(current, undefined);
    expect(comparison.added).toHaveLength(2);
    expect(comparison.resolved).toHaveLength(0);
  });

  it('separates added, unchanged, and resolved findings', () => {
    const previous = entry({
      fingerprints: [current[0].fingerprint, 'gone-fingerprint'],
    });
    const comparison = compareWithScan(current, previous);
    expect(comparison.unchanged.map((item) => item.fingerprint)).toEqual([current[0].fingerprint]);
    expect(comparison.added.map((item) => item.fingerprint)).toEqual([current[1].fingerprint]);
    expect(comparison.resolved).toEqual(['gone-fingerprint']);
  });

  it('flags a finding that disappeared and came back', () => {
    const history = [
      entry({ id: '3', startedAt: 3_000, fingerprints: [current[0].fingerprint] }),
      entry({ id: '2', startedAt: 2_000, fingerprints: [] }),
      entry({ id: '1', startedAt: 1_000, fingerprints: [current[0].fingerprint] }),
    ];
    const recurring = findRecurring(new Set(current.map((item) => item.fingerprint)), history);
    expect(recurring.has(current[0].fingerprint)).toBe(true);
    expect(recurring.has(current[1].fingerprint)).toBe(false);
  });

  it('does not flag a finding that was simply always present', () => {
    const history = [
      entry({ id: '2', startedAt: 2_000, fingerprints: [current[0].fingerprint] }),
      entry({ id: '1', startedAt: 1_000, fingerprints: [current[0].fingerprint] }),
    ];
    expect(findRecurring(new Set([current[0].fingerprint]), history).size).toBe(0);
  });

  it('needs at least two past scans before it can call anything recurring', () => {
    expect(findRecurring(new Set(['x']), [entry({ fingerprints: ['x'] })]).size).toBe(0);
  });

  it('builds an oldest-first score trend', () => {
    const trend = scoreTrend([
      entry({ id: 'b', startedAt: 2_000, score: 70 }),
      entry({ id: 'a', startedAt: 1_000, score: 50 }),
    ]);
    expect(trend.map((point) => point.score)).toEqual([50, 70]);
  });
});
