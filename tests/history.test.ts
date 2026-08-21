import { describe, expect, it } from 'vitest';
import {
  applyRetention,
  historyLimits,
  summarizeScan,
  type ScanHistoryEntry,
} from '../src/background/historyStore';
import { compareWithScan, findRecurring, issueKey, scoreTrend } from '../src/core/history';
import { HISTORY_STORE, SESSION_STORE, upgradeSchema } from '../src/background/database';
import { createFinding } from '../src/core/findings';
import type { Finding, ScanState } from '../src/types/finding';

function finding(
  ruleId: string,
  summary: string,
  severity: Finding['severity'] = 'High',
  url = 'https://example.test/page',
  selector?: string,
): Finding {
  return createFinding({
    ruleId,
    title: ruleId,
    description: 'description',
    whyItMatters: 'why',
    category: 'Errors',
    severity,
    confidence: 'Confirmed',
    url,
    origin: 'https://example.test',
    selector,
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
    expect(summary.issueKeys).toEqual([...new Set(findings.map(issueKey))]);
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
    expect(comparison.moved).toHaveLength(0);
    expect(comparison.resolved).toHaveLength(0);
  });

  it('separates added, unchanged, and resolved findings', () => {
    const previous = entry({
      fingerprints: [current[0].fingerprint],
      issueKeys: [issueKey(current[0]), 'gone-issue'],
    });
    const comparison = compareWithScan(current, previous);
    expect(comparison.unchanged.map((item) => item.fingerprint)).toEqual([current[0].fingerprint]);
    expect(comparison.added.map((item) => item.fingerprint)).toEqual([current[1].fingerprint]);
    expect(comparison.moved).toHaveLength(0);
    expect(comparison.resolved).toEqual(['gone-issue']);
  });

  /**
   * 화면 구조가 바뀌면 지문이 달라집니다. 예전에는 같은 문제가 "새 문제 + 사라진 문제"로 갈라져
   * 실제로는 아무것도 고치지 않았는데 진전이 있는 것처럼 보였습니다.
   */
  it('treats a moved element as the same problem, not new plus resolved', () => {
    const before = finding(
      'a11y.image-alt',
      'alt 없음',
      'Low',
      'https://example.test/page',
      '#old',
    );
    const after = finding('a11y.image-alt', 'alt 없음', 'Low', 'https://example.test/page', '#new');
    expect(after.fingerprint).not.toBe(before.fingerprint);
    expect(issueKey(after)).toBe(issueKey(before));
    const previous = entry({
      fingerprints: [before.fingerprint],
      issueKeys: [issueKey(before)],
    });
    const comparison = compareWithScan([after], previous);
    expect(comparison.added).toHaveLength(0);
    expect(comparison.resolved).toHaveLength(0);
    expect(comparison.moved.map((item) => item.fingerprint)).toEqual([after.fingerprint]);
  });

  it('ignores the query string when matching the same page', () => {
    const before = finding('network.slow', 'slow', 'Low', 'https://example.test/list?page=1');
    const after = finding('network.slow', 'slow', 'Low', 'https://example.test/list?page=7');
    expect(issueKey(after)).toBe(issueKey(before));
    // 다른 경로는 다른 문제로 봅니다.
    expect(issueKey(finding('network.slow', 'slow', 'Low', 'https://example.test/other'))).not.toBe(
      issueKey(before),
    );
  });

  it('groups rules that share a prefix so one server change reads as one problem', () => {
    const csp = finding('headers.missing.content-security-policy', 'csp');
    const hsts = finding('headers.missing.strict-transport-security', 'hsts');
    expect(issueKey(csp)).toBe(issueKey(hsts));
  });

  it('falls back to fingerprint matching for records saved before issue keys existed', () => {
    const previous = entry({ fingerprints: [current[0].fingerprint, 'gone-fingerprint'] });
    const comparison = compareWithScan(current, previous);
    expect(comparison.unchanged).toHaveLength(1);
    expect(comparison.added).toHaveLength(1);
    expect(comparison.moved).toHaveLength(0);
    expect(comparison.resolved).toEqual(['gone-fingerprint']);
  });

  it('flags a finding that disappeared and came back', () => {
    const history = [
      entry({ id: '3', startedAt: 3_000, issueKeys: [issueKey(current[0])] }),
      entry({ id: '2', startedAt: 2_000, issueKeys: [] }),
      entry({ id: '1', startedAt: 1_000, issueKeys: [issueKey(current[0])] }),
    ];
    const recurring = findRecurring(current, history);
    expect(recurring.has(issueKey(current[0]))).toBe(true);
    expect(recurring.has(issueKey(current[1]))).toBe(false);
  });

  it('does not flag a finding that was simply always present', () => {
    const history = [
      entry({ id: '2', startedAt: 2_000, issueKeys: [issueKey(current[0])] }),
      entry({ id: '1', startedAt: 1_000, issueKeys: [issueKey(current[0])] }),
    ];
    expect(findRecurring([current[0]], history).size).toBe(0);
  });

  it('needs at least two past scans before it can call anything recurring', () => {
    expect(findRecurring(current, [entry({ issueKeys: [issueKey(current[0])] })]).size).toBe(0);
  });

  it('still recognizes recurrence in records saved before issue keys existed', () => {
    const history = [
      entry({ id: '3', startedAt: 3_000, fingerprints: [current[0].fingerprint] }),
      entry({ id: '2', startedAt: 2_000, fingerprints: [] }),
      entry({ id: '1', startedAt: 1_000, fingerprints: [current[0].fingerprint] }),
    ];
    expect(findRecurring(current, history).has(issueKey(current[0]))).toBe(true);
  });

  it('builds an oldest-first score trend', () => {
    const trend = scoreTrend([
      entry({ id: 'b', startedAt: 2_000, score: 70 }),
      entry({ id: 'a', startedAt: 1_000, score: 50 }),
    ]);
    expect(trend.map((point) => point.score)).toEqual([50, 70]);
  });
});

describe('database schema upgrade', () => {
  /** 기존 사용자는 버전 1(세션 저장소만 존재)에서 올라옵니다. */
  function fakeDatabase(existing: string[]) {
    const created: Array<{ name: string; keyPath: string; indexes: string[] }> = [];
    const names = new Set(existing);
    return {
      created,
      database: {
        objectStoreNames: { contains: (name: string) => names.has(name) },
        createObjectStore(name: string, options: { keyPath: string }) {
          const record = { name, keyPath: options.keyPath, indexes: [] as string[] };
          created.push(record);
          names.add(name);
          return {
            createIndex(indexName: string) {
              record.indexes.push(indexName);
              return undefined;
            },
          };
        },
      },
    };
  }

  it('creates both stores on a first install', () => {
    const { database, created } = fakeDatabase([]);
    upgradeSchema(database);
    expect(created.map((store) => store.name)).toEqual([SESSION_STORE, HISTORY_STORE]);
    expect(created[0].keyPath).toBe('tabId');
    expect(created[1].keyPath).toBe('id');
    expect(created[1].indexes).toEqual(['origin', 'startedAt']);
  });

  it('adds only the history store when upgrading from version 1', () => {
    const { database, created } = fakeDatabase([SESSION_STORE]);
    upgradeSchema(database);
    // 기존 세션 저장소를 다시 만들지 않으므로 저장된 세션이 사라지지 않습니다.
    expect(created.map((store) => store.name)).toEqual([HISTORY_STORE]);
  });

  it('is safe to run again when nothing changed', () => {
    const { database, created } = fakeDatabase([SESSION_STORE, HISTORY_STORE]);
    upgradeSchema(database);
    expect(created).toEqual([]);
  });
});
