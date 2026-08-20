import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Confidence, Finding, FindingCategory, ScanState, Severity } from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import { categories, confidences, severities } from '../types/finding';
import { originPattern } from '../messaging/validation';
import { downloadReport } from '../reporting/export';
import '../ui/base.css';
import './panel.css';

type View = 'Overview' | 'Findings' | 'Errors' | 'Network' | 'Performance';
const views: View[] = ['Overview', 'Findings', 'Errors', 'Network', 'Performance'];
const tabId = chrome.devtools?.inspectedWindow?.tabId;

function score(findings: Finding[]): number {
  const weights: Record<Severity, number> = { Critical: 25, High: 12, Medium: 5, Low: 2, Info: 0 };
  return Math.max(0, 100 - findings.reduce((sum, finding) => sum + weights[finding.severity], 0));
}

function count<T extends string>(
  items: Finding[],
  field: 'severity' | 'confidence',
  value: T,
): number {
  return items.filter((item) => item[field] === value).length;
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: string;
}): React.JSX.Element {
  return (
    <div className="stat card">
      <span className="muted">{label}</span>
      <strong className={tone}>{value}</strong>
    </div>
  );
}

function FindingRow({
  finding,
  selected,
  onSelect,
}: {
  finding: Finding;
  selected: boolean;
  onSelect: () => void;
}): React.JSX.Element {
  return (
    <button className={`finding-row ${selected ? 'selected' : ''}`} onClick={onSelect}>
      <span className={`pill sev-${finding.severity}`}>{finding.severity}</span>
      <span className="finding-main">
        <strong>{finding.title}</strong>
        <small>{finding.evidence.summary}</small>
      </span>
      <span className="pill">{finding.confidence}</span>
      <span className="muted category">{finding.category}</span>
    </button>
  );
}

function Detail({
  finding,
  onClose,
}: {
  finding: Finding;
  onClose: () => void;
}): React.JSX.Element {
  const [feedback, setFeedback] = useState('');
  const highlight = async (): Promise<void> => {
    if (!finding.selector || tabId === undefined) return;
    const response = (await chrome.runtime.sendMessage({
      type: 'HIGHLIGHT_ELEMENT',
      tabId,
      selector: finding.selector,
    })) as RuntimeResponse;
    setFeedback(response.ok ? (response.message ?? 'Highlighted') : response.error);
  };
  return (
    <aside className="drawer">
      <header>
        <div>
          <span className={`pill sev-${finding.severity}`}>{finding.severity}</span>{' '}
          <span className="pill">{finding.confidence}</span>
          <h2>{finding.title}</h2>
        </div>
        <button aria-label="Close details" onClick={onClose}>
          ×
        </button>
      </header>
      <section>
        <h3>What happened</h3>
        <p>{finding.description}</p>
      </section>
      <section>
        <h3>Evidence</h3>
        <p>{finding.evidence.summary}</p>
        {finding.evidence.snippet && <pre>{finding.evidence.snippet}</pre>}
      </section>
      <section>
        <h3>Why it matters</h3>
        <p>{finding.whyItMatters}</p>
      </section>
      <section>
        <h3>Confidence</h3>
        <p>{finding.confidence}. SearchDev did not inject an exploit payload.</p>
      </section>
      <section>
        <h3>How to fix</h3>
        <p>{finding.recommendation}</p>
      </section>
      <section>
        <h3>Location</h3>
        <p className="mono wrap">
          {finding.sourceFile ?? finding.url}
          {finding.line ? `:${finding.line}${finding.column ? `:${finding.column}` : ''}` : ''}
          {finding.selector ? `\n${finding.selector}` : ''}
        </p>
      </section>
      <footer>
        {finding.selector && <button onClick={() => void highlight()}>Highlight Element</button>}
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(JSON.stringify(finding, null, 2))
              .then(() => setFeedback('Copied'))
          }
        >
          Copy
        </button>
        {feedback && <span className="muted">{feedback}</span>}
      </footer>
    </aside>
  );
}

function Panel(): React.JSX.Element {
  const [view, setView] = useState<View>('Overview');
  const [context, setContext] = useState<TabContext>();
  const [state, setState] = useState<ScanState>();
  const [selected, setSelected] = useState<Finding>();
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<Severity | 'All'>('All');
  const [confidence, setConfidence] = useState<Confidence | 'All'>('All');
  const [category, setCategory] = useState<FindingCategory | 'All'>('All');
  const [sort, setSort] = useState<'severity' | 'newest'>('severity');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    if (tabId === undefined) return;
    const [tabResponse, stateResponse] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'GET_TAB_CONTEXT', tabId }) as Promise<RuntimeResponse>,
      chrome.runtime.sendMessage({ type: 'GET_STATE', tabId }) as Promise<RuntimeResponse>,
    ]);
    if (tabResponse.ok) setContext(tabResponse.context);
    if (stateResponse.ok) setState(stateResponse.state);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    const listener = (url: string): void => {
      if (tabId === undefined) return;
      window.setTimeout(() => {
        void chrome.runtime.sendMessage({ type: 'START_SCAN', tabId, url }).then(refresh);
      }, 600);
    };
    chrome.devtools.network.onNavigated.addListener(listener);
    return () => chrome.devtools.network.onNavigated.removeListener(listener);
  }, [refresh]);

  const allow = async (): Promise<void> => {
    const pattern = context && originPattern(context.url);
    if (!pattern) return;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    setNotice(granted ? 'Site access granted.' : 'Permission was not granted.');
    await refresh();
  };
  const enableCookies = async (): Promise<void> => {
    const granted = await chrome.permissions.request({ permissions: ['cookies'] });
    setNotice(
      granted
        ? 'Cookie metadata inspection enabled. Values are never retained.'
        : 'Cookie permission was not granted.',
    );
    await refresh();
  };
  const quickScan = async (): Promise<void> => {
    if (!context || tabId === undefined) return;
    const response = (await chrome.runtime.sendMessage({
      type: 'START_SCAN',
      tabId,
      url: context.url,
    })) as RuntimeResponse;
    setNotice(response.ok ? 'Passive analysis started.' : response.error);
    await refresh();
  };
  const reloadScan = async (): Promise<void> => {
    if (
      !context ||
      tabId === undefined ||
      !window.confirm(
        `Reload ${context.origin} and record from navigation start? Unsaved page input may be lost.`,
      )
    )
      return;
    await chrome.runtime.sendMessage({ type: 'RESET_SCAN', tabId, url: context.url });
    setNotice('Reloading and recording network activity…');
    chrome.devtools.inspectedWindow.reload({ ignoreCache: true });
    await refresh();
  };
  const stop = async (): Promise<void> => {
    if (tabId !== undefined) {
      await chrome.runtime.sendMessage({ type: 'STOP_SCAN', tabId });
      await refresh();
    }
  };
  const crawl = async (): Promise<void> => {
    if (
      !context ||
      tabId === undefined ||
      !window.confirm(
        `Start a conservative authenticated GET-only crawl of ${context.origin}?\n\nScope: same origin · depth 2 · max 30 pages · 2 requests/second · dangerous URL terms excluded.`,
      )
    )
      return;
    const response = (await chrome.runtime.sendMessage({
      type: 'START_CRAWL',
      tabId,
      url: context.url,
      maxPages: 30,
      maxDepth: 2,
    })) as RuntimeResponse;
    setNotice(response.ok ? 'Active crawl started. Use Stop at any time.' : response.error);
    await refresh();
  };

  const filtered = useMemo(() => {
    const rank = Object.fromEntries(severities.map((item, index) => [item, index])) as Record<
      Severity,
      number
    >;
    return (state?.findings ?? [])
      .filter((finding) => {
        const text =
          `${finding.title} ${finding.evidence.summary} ${finding.url} ${finding.ruleId}`.toLowerCase();
        return (
          (!query || text.includes(query.toLowerCase())) &&
          (severity === 'All' || finding.severity === severity) &&
          (confidence === 'All' || finding.confidence === confidence) &&
          (category === 'All' || finding.category === category) &&
          (view !== 'Errors' || finding.category === 'Errors')
        );
      })
      .sort((a, b) =>
        sort === 'newest' ? b.timestamp - a.timestamp : rank[a.severity] - rank[b.severity],
      )
      .slice(0, 500);
  }, [state, query, severity, confidence, category, sort, view]);

  const findings = state?.findings ?? [];
  const duration = state?.metrics.startedAt
    ? Math.max(0, (state.metrics.completedAt ?? Date.now()) - state.metrics.startedAt)
    : 0;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span>SD</span>
          <strong>SearchDev</strong>
        </div>
        <nav>
          {views.map((item) => (
            <button
              key={item}
              className={view === item ? 'active' : ''}
              onClick={() => setView(item)}
            >
              {item}
              <small>
                {item === 'Findings'
                  ? findings.length
                  : item === 'Errors'
                    ? count(findings, 'severity', 'Critical') +
                      findings.filter((f) => f.category === 'Errors').length
                    : ''}
              </small>
            </button>
          ))}
        </nav>
        <div className="scope">
          <span className="muted">Authorized scope</span>
          <strong>{context?.origin || 'No web origin'}</strong>
          <small>Passive by default · local processing</small>
        </div>
      </aside>
      <main className="workspace">
        <header className="toolbar">
          <div>
            <h1>{view}</h1>
            <span className={`status ${state?.phase ?? 'Stopped'}`}>
              {state?.phase ?? 'Stopped'}
            </span>
          </div>
          <div className="toolbar-actions">
            {!context?.permissionGranted && (
              <button className="primary" onClick={() => void allow()}>
                Allow this site
              </button>
            )}
            {context?.permissionGranted && !context.cookiePermissionGranted && (
              <button onClick={() => void enableCookies()}>Enable Cookie Audit</button>
            )}
            <button
              className="primary"
              disabled={!context?.permissionGranted}
              onClick={() => void quickScan()}
            >
              Quick Scan
            </button>
            <button disabled={!context?.permissionGranted} onClick={() => void reloadScan()}>
              Reload &amp; Scan
            </button>
            <button disabled={!context?.permissionGranted} onClick={() => void crawl()}>
              Active Crawl…
            </button>
            <button
              className="danger"
              disabled={!state || state.phase === 'Stopped'}
              onClick={() => void stop()}
            >
              Stop
            </button>
            <select
              aria-label="Export report"
              defaultValue=""
              onChange={(event) => {
                if (state && event.target.value)
                  downloadReport(state, event.target.value as 'json' | 'md' | 'html');
                event.target.value = '';
              }}
            >
              <option value="">Export…</option>
              <option value="json">JSON</option>
              <option value="md">Markdown</option>
              <option value="html">HTML</option>
            </select>
          </div>
        </header>
        {notice && <div className="banner">{notice}</div>}
        {view === 'Overview' && (
          <section className="overview">
            <div className="score card">
              <span>Health score</span>
              <strong>{score(findings)}</strong>
              <small>Heuristic, not a compliance grade</small>
            </div>
            <div className="stats">
              {severities.map((item) => (
                <Stat
                  key={item}
                  label={item}
                  value={count(findings, 'severity', item)}
                  tone={`sev-${item}`}
                />
              ))}
              {confidences.map((item) => (
                <Stat key={item} label={item} value={count(findings, 'confidence', item)} />
              ))}
              <Stat label="URLs scanned" value={state?.metrics.pagesScanned ?? 0} />
              <Stat label="HTTP requests" value={state?.metrics.httpRequests ?? 0} />
              <Stat label="Scan time" value={`${(duration / 1000).toFixed(1)}s`} />
            </div>
            {state?.analyzerErrors.map((error) => (
              <p className="error" key={error}>
                {error}
              </p>
            ))}
            <section className="recent card">
              <h2>Highest priority findings</h2>
              {[...findings]
                .sort((a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity))
                .slice(0, 8)
                .map((finding) => (
                  <FindingRow
                    key={finding.id}
                    finding={finding}
                    selected={selected?.id === finding.id}
                    onSelect={() => setSelected(finding)}
                  />
                ))}
              {!findings.length && (
                <p className="empty">
                  Run a scan to collect local diagnostics. A clean result does not prove the site is
                  secure.
                </p>
              )}
            </section>
          </section>
        )}
        {(view === 'Findings' || view === 'Errors') && (
          <section className="list-view">
            <div className="filters">
              <input
                placeholder="Search title, evidence, URL…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <select
                value={severity}
                onChange={(event) => setSeverity(event.target.value as Severity | 'All')}
              >
                <option>All</option>
                {severities.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                value={confidence}
                onChange={(event) => setConfidence(event.target.value as Confidence | 'All')}
              >
                <option>All</option>
                {confidences.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value as FindingCategory | 'All')}
              >
                <option>All</option>
                {categories.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as 'severity' | 'newest')}
              >
                <option value="severity">Severity</option>
                <option value="newest">Newest</option>
              </select>
            </div>
            <div className="finding-list">
              {filtered.map((finding) => (
                <FindingRow
                  key={finding.id}
                  finding={finding}
                  selected={selected?.id === finding.id}
                  onSelect={() => setSelected(finding)}
                />
              ))}
              {!filtered.length && <p className="empty">No matching findings.</p>}
            </div>
          </section>
        )}
        {view === 'Network' && (
          <section className="network-view card">
            <div className="network-head">
              <span>Method</span>
              <span>Status</span>
              <span>URL</span>
              <span>Type</span>
              <span>Duration</span>
              <span>Transfer</span>
            </div>
            {(state?.networkRecords ?? [])
              .slice(-500)
              .reverse()
              .map((record) => (
                <div className="network-row" key={record.requestId}>
                  <span>{record.method}</span>
                  <span className={record.status >= 400 ? 'sev-High' : ''}>
                    {record.status || 'failed'}
                  </span>
                  <span className="mono" title={record.url}>
                    {record.url}
                  </span>
                  <span>{record.mimeType || '—'}</span>
                  <span>{Math.round(record.duration)} ms</span>
                  <span>{Math.round(record.transferSize / 1024)} KB</span>
                </div>
              ))}
            {!state?.networkRecords.length && (
              <p className="empty">Open this panel before navigation, or use Reload &amp; Scan.</p>
            )}
          </section>
        )}
        {view === 'Performance' && (
          <section className="performance">
            <div className="stats">
              {Object.entries(state?.metrics.navigation ?? {}).map(([key, value]) => (
                <Stat
                  key={key}
                  label={key.toUpperCase()}
                  value={
                    typeof value === 'number'
                      ? key === 'cls'
                        ? value.toFixed(3)
                        : `${Math.round(value)} ms`
                      : 'Unavailable'
                  }
                />
              ))}
            </div>
            <p className="muted">
              Metrics are shown only when the browser exposed them. INP and LCP may be partial when
              recording starts after page load.
            </p>
          </section>
        )}
      </main>
      {selected && <Detail finding={selected} onClose={() => setSelected(undefined)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Panel />);
