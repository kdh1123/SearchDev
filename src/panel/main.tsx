import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  Confidence,
  Finding,
  FindingCategory,
  NetworkRecord,
  RuleSettings,
  ScanPreset,
  ScanState,
  Severity,
} from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import type { CrawlPreview } from '../crawler/sameOriginCrawler';
import { categories, confidences, severities } from '../types/finding';
import { originPattern } from '../messaging/validation';
import { downloadReport } from '../reporting/export';
import { applyScanPreset, defaultRuleSettings, visibleFindings } from '../core/settings';
import { calculateHealth } from '../core/health';
import {
  categoryKo,
  confidenceKo,
  glossary,
  localizeFinding,
  phaseKo,
  ruleLabelKo,
  severityExplanation,
  severityKo,
} from '../ui/korean';
import '../ui/base.css';
import './panel.css';

type View = 'overview' | 'findings' | 'errors' | 'network' | 'performance' | 'settings';
const views: Array<{ id: View; label: string }> = [
  { id: 'overview', label: '종합 안내' },
  { id: 'findings', label: '발견 사항' },
  { id: 'errors', label: '오류' },
  { id: 'network', label: '통신 기록' },
  { id: 'performance', label: '속도·반응성' },
  { id: 'settings', label: '검사 설정' },
];
const tabId = chrome.devtools?.inspectedWindow?.tabId;
const presetCopy: Record<ScanPreset, { label: string; description: string }> = {
  quick: { label: '빠른 검사', description: '현재 화면을 짧은 시간 안에 핵심 위주로 확인' },
  standard: { label: '표준 검사', description: '속도와 확인 범위가 균형 잡힌 기본 검사' },
  thorough: { label: '정밀 검사', description: '큰 화면과 삽입 화면을 더 넓게 확인' },
};

function count<T extends string>(
  items: Finding[],
  field: 'severity' | 'confidence',
  value: T,
): number {
  return items.filter((item) => item[field] === value).length;
}
function Term({ children, term }: { children: React.ReactNode; term: string }): React.JSX.Element {
  return (
    <span className="term" title={glossary[term] ?? term}>
      {children}
    </span>
  );
}
function Stat({
  label,
  value,
  tone,
  help,
}: {
  label: string;
  value: string | number;
  tone?: string;
  help?: string;
}): React.JSX.Element {
  return (
    <div className="stat card" title={help}>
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
  const shown = localizeFinding(finding);
  return (
    <button className={`finding-row ${selected ? 'selected' : ''}`} onClick={onSelect}>
      <span className={`pill sev-${finding.severity}`}>{severityKo[finding.severity]}</span>
      <span className="finding-main">
        <strong>{shown.title}</strong>
        <small>{shown.description}</small>
      </span>
      <span className="pill">{confidenceKo[finding.confidence]}</span>
      <span className="muted category">{categoryKo[finding.category]}</span>
    </button>
  );
}
function Detail({
  finding,
  onClose,
  onSuppress,
}: {
  finding: Finding;
  onClose: () => void;
  onSuppress: () => void;
}): React.JSX.Element {
  const [feedback, setFeedback] = useState('');
  const shown = localizeFinding(finding);
  const highlight = async (): Promise<void> => {
    if (!finding.selector || tabId === undefined) return;
    const response = (await chrome.runtime.sendMessage({
      type: 'HIGHLIGHT_ELEMENT',
      tabId,
      selector: finding.selector,
    })) as RuntimeResponse;
    setFeedback(response.ok ? (response.message ?? '화면 요소를 표시했습니다.') : response.error);
  };
  return (
    <aside className="drawer" aria-label="발견 사항 상세 설명">
      <header>
        <div>
          <span className={`pill sev-${finding.severity}`}>{severityKo[finding.severity]}</span>{' '}
          <span className="pill">{confidenceKo[finding.confidence]}</span>
          <h2>{shown.title}</h2>
        </div>
        <button aria-label="상세 설명 닫기" onClick={onClose}>
          ×
        </button>
      </header>
      <section>
        <h3>무슨 일이 발견됐나요?</h3>
        <p>{shown.description}</p>
      </section>
      <section>
        <h3>확인한 근거</h3>
        <p>{finding.evidence.summary}</p>
        {finding.evidence.snippet && <pre>{finding.evidence.snippet}</pre>}
      </section>
      <section>
        <h3>왜 중요한가요?</h3>
        <p>{shown.whyItMatters}</p>
      </section>
      <section>
        <h3>현재 위험 정도</h3>
        <p>
          {severityKo[finding.severity]} — {severityExplanation[finding.severity]}
        </p>
      </section>
      <section>
        <h3>근거의 확인 정도</h3>
        <p>{confidenceKo[finding.confidence]} — 공격용 값을 넣지 않고 관찰한 내용만 표시합니다.</p>
      </section>
      <section>
        <h3>개발자에게 무엇을 요청하면 되나요?</h3>
        <p>{shown.recommendation}</p>
      </section>
      <section>
        <h3>발견 위치</h3>
        <p className="mono wrap">
          {finding.sourceFile ?? finding.url}
          {finding.line ? `:${finding.line}${finding.column ? `:${finding.column}` : ''}` : ''}
          {finding.selector ? `\n${finding.selector}` : ''}
        </p>
      </section>
      <footer>
        {finding.selector && <button onClick={() => void highlight()}>화면에서 위치 표시</button>}
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(JSON.stringify(finding, null, 2))
              .then(() => setFeedback('복사했습니다.'))
              .catch(() => setFeedback('복사하지 못했습니다. 내용을 직접 선택해 복사해 주세요.'))
          }
        >
          내용 복사
        </button>
        <button onClick={onSuppress}>이 규칙 숨기기</button>
        {feedback && <span className="muted">{feedback}</span>}
      </footer>
    </aside>
  );
}
function NetworkGrid({ records }: { records: NetworkRecord[] }): React.JSX.Element {
  const rowHeight = 36,
    viewportHeight = 480;
  const [scrollTop, setScrollTop] = useState(0);
  const ordered = useMemo(() => [...records].reverse(), [records]);
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - 6);
  const end = Math.min(ordered.length, start + Math.ceil(viewportHeight / rowHeight) + 12);
  return (
    <div
      className="virtual-network"
      style={{ height: viewportHeight }}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <div className="virtual-network-space" style={{ height: ordered.length * rowHeight }}>
        {ordered.slice(start, end).map((record, offset) => (
          <div
            className="network-row virtual-row"
            style={{ transform: `translateY(${(start + offset) * rowHeight}px)` }}
            key={`${record.requestId}:${start + offset}`}
          >
            <span>{record.method}</span>
            <span className={record.status >= 400 ? 'sev-High' : ''}>
              {record.status || '실패'}
            </span>
            <span className="mono" title={record.url}>
              {record.url}
            </span>
            <span>{record.mimeType || '알 수 없음'}</span>
            <span>{Math.round(record.duration)} ms</span>
            <span>{Math.round(record.transferSize / 1024)} KB</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function SettingsView({
  settings,
  findings,
  onSave,
}: {
  settings: RuleSettings;
  findings: Finding[];
  onSave: (next: RuleSettings) => Promise<void>;
}): React.JSX.Element {
  const [draft, setDraft] = useState(settings);
  useEffect(() => setDraft(settings), [settings]);
  const number = (key: keyof RuleSettings, label: string, unit: string): React.JSX.Element => (
    <label>
      <span
        className={label.includes('섀도우') || label.includes('iframe') ? 'term' : undefined}
        title={
          label.includes('섀도우')
            ? glossary['섀도우 DOM']
            : label.includes('iframe')
              ? glossary.iframe
              : undefined
        }
      >
        {label}
      </span>
      <span className="setting-input">
        <input
          type="number"
          value={draft[key] as number}
          onChange={(event) => setDraft({ ...draft, [key]: Number(event.target.value) })}
        />{' '}
        {unit}
      </span>
    </label>
  );
  return (
    <section className="settings-view">
      <div className="card settings-card preset-card wide">
        <h2>검사 프리셋</h2>
        <p className="muted">일반 사용자는 아래 세 가지 중 하나만 선택하면 됩니다.</p>
        <div className="preset-options">
          {(Object.keys(presetCopy) as ScanPreset[]).map((preset) => (
            <button
              key={preset}
              className={draft.scanPreset === preset ? 'selected' : ''}
              onClick={() => setDraft(applyScanPreset(draft, preset))}
            >
              <strong>{presetCopy[preset].label}</strong>
              <small>{presetCopy[preset].description}</small>
            </button>
          ))}
        </div>
        <button className="primary save-preset" onClick={() => void onSave(draft)}>
          선택한 프리셋 저장
        </button>
      </div>
      <details className="advanced-settings wide">
        <summary>고급 설정</summary>
        <p className="muted">개발자나 상세 기준을 조정해야 하는 경우에만 사용하세요.</p>
        <div className="advanced-settings-grid">
          <div className="card settings-card">
            <h2>통신 검사 기준</h2>
            {number('slowRequestMs', '느린 요청 기준', 'ms')}
            {number('verySlowRequestMs', '매우 느린 요청 기준', 'ms')}
            {number('largeScriptBytes', '큰 자바스크립트 파일', 'byte')}
            {number('largeImageBytes', '큰 이미지 파일', 'byte')}
            {number('largeOtherBytes', '기타 큰 파일', 'byte')}
          </div>
          <div className="card settings-card">
            <h2>화면 구조 탐색 예산</h2>
            {number('maxDomNodes', '화면 요소 한도', '개')}
            {number('maxDomDepth', '중첩 깊이 한도', '단계')}
            {number('maxShadowRoots', '섀도우 DOM 한도', '개')}
            {number('maxSameOriginFrames', '동일 출처 iframe 한도', '개')}
            {number('domTimeBudgetMs', '탐색 시간 한도', 'ms')}
          </div>
          <div className="card settings-card wide">
            <h2>숨김 규칙과 기준선</h2>
            <p className="muted">
              숨긴 규칙과 기준선에 이미 포함된 항목은 점수와 기본 목록에서 제외됩니다.
            </p>
            <label>
              <span>숨길 규칙 ID (한 줄에 하나)</span>
              <textarea
                value={draft.suppressedRuleIds.join('\n')}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    suppressedRuleIds: event.target.value
                      .split('\n')
                      .map((v) => v.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <div className="settings-actions">
              <button
                onClick={() =>
                  setDraft({
                    ...draft,
                    baselineFingerprints: findings.map((finding) => finding.fingerprint),
                  })
                }
              >
                현재 결과를 기준선으로 저장
              </button>
              <button onClick={() => setDraft({ ...draft, baselineFingerprints: [] })}>
                기준선 비우기
              </button>
              <button className="primary" onClick={() => void onSave(draft)}>
                설정 저장
              </button>
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}

function Panel(): React.JSX.Element {
  const [view, setView] = useState<View>('overview');
  const [context, setContext] = useState<TabContext>();
  const [state, setState] = useState<ScanState>();
  const [settings, setSettings] = useState<RuleSettings>(defaultRuleSettings);
  const [selected, setSelected] = useState<Finding>();
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<Severity | 'All'>('All');
  const [confidence, setConfidence] = useState<Confidence | 'All'>('All');
  const [category, setCategory] = useState<FindingCategory | 'All'>('All');
  const [sort, setSort] = useState<'severity' | 'newest'>('severity');
  const [notice, setNotice] = useState('');
  const [crawlPreview, setCrawlPreview] = useState<CrawlPreview>();
  const lastImportant = useRef('');
  const refresh = useCallback(async () => {
    if (tabId === undefined) return;
    const [tabResponse, stateResponse, settingsResponse] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'GET_TAB_CONTEXT', tabId }) as Promise<RuntimeResponse>,
      chrome.runtime.sendMessage({ type: 'GET_STATE', tabId }) as Promise<RuntimeResponse>,
      chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }) as Promise<RuntimeResponse>,
    ]);
    if (tabResponse.ok) setContext(tabResponse.context);
    if (stateResponse.ok) setState(stateResponse.state);
    if (settingsResponse.ok && settingsResponse.settings) setSettings(settingsResponse.settings);
  }, []);
  const busy =
    state?.phase === 'Analyzing' || state?.phase === 'Reloading' || state?.phase === 'Recording';
  useEffect(() => {
    void refresh();
    // 검사가 진행 중일 때만 자주 새로 고칩니다. 끝난 뒤에는 간격을 늘려 불필요한 통신을 줄입니다.
    const timer = window.setInterval(() => void refresh(), busy ? 750 : 3_000);
    return () => window.clearInterval(timer);
  }, [refresh, busy]);
  useEffect(() => {
    const listener = (): void => {
      setNotice('페이지 이동을 확인했습니다. 결과를 다시 불러오는 중입니다.');
      window.setTimeout(() => void refresh(), 900);
    };
    chrome.devtools.network.onNavigated.addListener(listener);
    return () => chrome.devtools.network.onNavigated.removeListener(listener);
  }, [refresh]);
  const allFindings = useMemo(() => state?.findings ?? [], [state?.findings]);
  const findings = useMemo(() => visibleFindings(allFindings, settings), [allFindings, settings]);
  const health = calculateHealth(state, findings);
  useEffect(() => {
    let important = '';
    if (context?.supported && !context.permissionGranted)
      important = '검사를 시작하려면 현재 사이트 접근을 먼저 허용해 주세요.';
    else if (state?.analyzerErrors.length)
      important = `일부 화면을 다 확인하지 못했습니다: ${state.analyzerErrors[0]}`;
    else if (
      state?.phase === 'Completed' &&
      findings.some((finding) => finding.severity === 'Critical' || finding.severity === 'High')
    )
      important = '중요도가 높은 문제가 발견되었습니다. 종합 안내에서 우선 확인해 주세요.';
    if (important && important !== lastImportant.current) {
      lastImportant.current = important;
      setNotice(important);
    }
  }, [context, state, findings]);
  const allow = async (): Promise<void> => {
    const pattern = context && originPattern(context.url);
    if (!pattern) return;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    setNotice(granted ? '현재 사이트 접근을 허용했습니다.' : '사이트 접근이 허용되지 않았습니다.');
    await refresh();
  };
  const enableCookies = async (): Promise<void> => {
    const granted = await chrome.permissions.request({ permissions: ['cookies'] });
    setNotice(
      granted
        ? '쿠키의 보안 설정 검사를 켰습니다. 쿠키 값은 저장하지 않습니다.'
        : '쿠키 검사 권한이 허용되지 않았습니다.',
    );
    await refresh();
  };
  const toggleAdvancedCapture = async (): Promise<void> => {
    if (tabId === undefined || !context?.advancedBuildAvailable) return;
    const response = (await chrome.runtime.sendMessage({
      type: context.advancedCaptureActive ? 'STOP_ADVANCED_CAPTURE' : 'START_ADVANCED_CAPTURE',
      tabId,
    })) as RuntimeResponse;
    setNotice(
      response.ok ? (response.message ?? '고급 통신 분석 상태를 변경했습니다.') : response.error,
    );
    await refresh();
  };
  const quickScan = async (): Promise<void> => {
    if (!context || tabId === undefined) return;
    setView('overview');
    setNotice('현재 화면을 분석하고 있습니다.');
    const response = (await chrome.runtime.sendMessage({
      type: 'START_SCAN',
      tabId,
      url: context.url,
    })) as RuntimeResponse;
    setNotice(response.ok ? '현재 화면 분석을 시작했습니다.' : response.error);
    await refresh();
  };
  const reloadScan = async (): Promise<void> => {
    if (
      !context ||
      tabId === undefined ||
      !window.confirm(
        `${context.origin} 페이지를 새로고침하고 처음부터 통신 기록을 수집할까요?\n\n작성 중인 내용은 사라질 수 있습니다.`,
      )
    )
      return;
    const response = (await chrome.runtime.sendMessage({
      type: 'RESET_SCAN',
      tabId,
      url: context.url,
    })) as RuntimeResponse;
    if (!response.ok) {
      setNotice(response.error);
      return;
    }
    setState(response.state);
    setView('overview');
    setNotice('페이지를 새로고침하고 있습니다. 완료되면 자동으로 화면 분석을 시작합니다.');
    chrome.devtools.inspectedWindow.reload({ ignoreCache: true });
  };
  const stop = async (): Promise<void> => {
    if (tabId !== undefined) {
      await chrome.runtime.sendMessage({ type: 'STOP_SCAN', tabId });
      setNotice('검사를 중지했습니다.');
      await refresh();
    }
  };
  const prepareCrawl = async (): Promise<void> => {
    if (!context || tabId === undefined) return;
    const response = (await chrome.runtime.sendMessage({
      type: 'PREVIEW_CRAWL',
      tabId,
      url: context.url,
      maxPages: 30,
      maxDepth: 2,
    })) as RuntimeResponse;
    if (response.ok && response.crawlPreview) setCrawlPreview(response.crawlPreview);
    else setNotice(response.ok ? '탐색할 링크를 찾지 못했습니다.' : response.error);
  };
  const crawl = async (): Promise<void> => {
    if (!context || tabId === undefined) return;
    setCrawlPreview(undefined);
    const response = (await chrome.runtime.sendMessage({
      type: 'START_CRAWL',
      tabId,
      url: context.url,
      maxPages: 30,
      maxDepth: 2,
    })) as RuntimeResponse;
    setNotice(
      response.ok
        ? '사이트 내부 링크 탐색을 시작했습니다. 언제든 중지할 수 있습니다.'
        : response.error,
    );
    await refresh();
  };
  const saveSettings = async (next: RuleSettings): Promise<void> => {
    const response = (await chrome.runtime.sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: next,
    })) as RuntimeResponse;
    if (response.ok && response.settings) {
      setSettings(response.settings);
      setNotice('검사 설정을 저장했습니다.');
    } else if (!response.ok) setNotice(response.error);
  };
  const filtered = useMemo(() => {
    const rank = Object.fromEntries(severities.map((item, index) => [item, index])) as Record<
      Severity,
      number
    >;
    return findings
      .filter((finding) => {
        const shown = localizeFinding(finding);
        const text =
          `${shown.title} ${shown.description} ${finding.evidence.summary} ${finding.url} ${finding.ruleId}`.toLowerCase();
        return (
          (!query || text.includes(query.toLowerCase())) &&
          (severity === 'All' || finding.severity === severity) &&
          (confidence === 'All' || finding.confidence === confidence) &&
          (category === 'All' || finding.category === category) &&
          (view !== 'errors' || finding.category === 'Errors')
        );
      })
      .sort((a, b) =>
        sort === 'newest' ? b.timestamp - a.timestamp : rank[a.severity] - rank[b.severity],
      )
      .slice(0, 2_000);
  }, [findings, query, severity, confidence, category, sort, view]);
  const duration = state?.metrics.startedAt
    ? Math.max(0, (state.metrics.completedAt ?? Date.now()) - state.metrics.startedAt)
    : 0;
  const redirects = (state?.networkRecords ?? []).filter((record) => record.redirectUrl);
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
              key={item.id}
              className={view === item.id ? 'active' : ''}
              onClick={() => setView(item.id)}
            >
              {item.label}
              <small>
                {item.id === 'findings'
                  ? findings.length
                  : item.id === 'errors'
                    ? findings.filter((f) => f.category === 'Errors').length
                    : ''}
              </small>
            </button>
          ))}
        </nav>
        <div className="scope">
          <span className="muted">검사 허용 범위</span>
          <strong>{context?.origin || '검사할 웹사이트 없음'}</strong>
          <small>기본은 읽기 전용 · 내 컴퓨터에서 처리</small>
        </div>
      </aside>
      {notice && (
        <div className="notice-modal" role="status">
          <button aria-label="알림 닫기" onClick={() => setNotice('')}>
            ×
          </button>
          <strong>알림</strong>
          <p>{notice}</p>
        </div>
      )}
      {crawlPreview && (
        <div
          className="crawl-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="탐색 주소 사전 확인"
        >
          <section className="crawl-preview card">
            <header>
              <div>
                <h2>사이트 내부 탐색 전 확인</h2>
                <p>
                  현재 화면에서 찾은 링크를 먼저 분류했습니다. 실제 탐색 중 새 링크가 추가될 수
                  있습니다.
                </p>
              </div>
              <button aria-label="닫기" onClick={() => setCrawlPreview(undefined)}>
                ×
              </button>
            </header>
            <div className="crawl-columns">
              <section>
                <h3>방문 예정 ({crawlPreview.included.length})</h3>
                <ul>
                  {crawlPreview.included.map((url) => (
                    <li className="mono" key={url}>
                      {url}
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h3>제외 주소 ({crawlPreview.excluded.length})</h3>
                <ul>
                  {crawlPreview.excluded.map((item) => (
                    <li key={`${item.url}:${item.reason}`}>
                      <span className="mono">{item.url}</span>
                      <small>{item.reason}</small>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            <p className="crawl-safety">
              GET 요청만 사용 · 같은 출처만 방문 · 최대 30페이지 · 초당 2회 · 중지 가능
            </p>
            <footer>
              <button onClick={() => setCrawlPreview(undefined)}>취소</button>
              <button className="primary" onClick={() => void crawl()}>
                확인하고 탐색 시작
              </button>
            </footer>
          </section>
        </div>
      )}
      <main className="workspace">
        <header className="toolbar">
          <div>
            <h1>{views.find((item) => item.id === view)?.label}</h1>
            <span className={`status ${state?.phase ?? 'Stopped'}`}>
              {state ? phaseKo[state.phase] : '검사 대기'}
            </span>
          </div>
          <div className="toolbar-actions">
            {!context?.permissionGranted && (
              <button
                className="primary"
                disabled={!context?.supported}
                onClick={() => void allow()}
              >
                이 사이트 허용
              </button>
            )}
            {context?.permissionGranted && !context.cookiePermissionGranted && (
              <button onClick={() => void enableCookies()}>쿠키 보안 설정 검사</button>
            )}
            {context?.advancedBuildAvailable && (
              <button onClick={() => void toggleAdvancedCapture()}>
                {context.advancedCaptureActive ? '고급 통신 분석 중지' : '고급 통신 분석'}
              </button>
            )}
            <button
              className="primary"
              disabled={!context?.permissionGranted || state?.phase === 'Analyzing'}
              onClick={() => void quickScan()}
            >
              {presetCopy[settings.scanPreset].label}
            </button>
            <button
              disabled={!context?.permissionGranted || state?.phase === 'Reloading'}
              onClick={() => void reloadScan()}
            >
              새로고침 후 검사
            </button>
            <button disabled={!context?.permissionGranted} onClick={() => void prepareCrawl()}>
              사이트 내부 탐색
            </button>
            <button
              className="danger"
              disabled={!state || state.phase === 'Stopped'}
              onClick={() => void stop()}
            >
              중지
            </button>
            <select
              aria-label="검사 보고서 내보내기"
              defaultValue=""
              onChange={(event) => {
                if (state && event.target.value)
                  downloadReport(
                    state,
                    event.target.value as 'json' | 'md' | 'html' | 'sarif',
                    settings,
                  );
                event.target.value = '';
              }}
            >
              <option value="">보고서 저장…</option>
              <option value="json">JSON 데이터</option>
              <option value="md">마크다운 문서</option>
              <option value="html">HTML 문서</option>
              <option value="sarif">SARIF 개발 도구용</option>
            </select>
          </div>
        </header>
        {view === 'overview' && (
          <section className="overview">
            <div className={`score card score-${health.label.replace(' ', '-')}`}>
              <Term term="사이트 건강 점수">사이트 건강 점수</Term>
              <strong>{health.score ?? '—'}</strong>
              <small>
                {health.score === null
                  ? '검사가 끝나면 표시됩니다.'
                  : `${health.label} · 참고용 점수이며 인증 등급이 아닙니다.`}
              </small>
              {Object.entries(health.deductionsByCategory).length > 0 && (
                <div className="score-deductions" aria-label="분야별 감점 원인">
                  {Object.entries(health.deductionsByCategory).map(([item, value]) => (
                    <span key={item}>
                      {categoryKo[item as FindingCategory]} -{value}
                    </span>
                  ))}
                </div>
              )}
              {health.topFactors.length > 0 && (
                <ul className="score-factors" aria-label="점수를 가장 많이 낮춘 항목">
                  {health.topFactors.map((factor) => (
                    <li key={factor.ruleId}>
                      <span>{ruleLabelKo(factor.ruleId, factor.category)}</span>
                      <small>{factor.count.toLocaleString()}곳</small>
                      <b>-{factor.deduction}</b>
                    </li>
                  ))}
                </ul>
              )}
              {health.score !== null && (
                <small className="score-note">
                  규칙 {health.contributingRules}개가 점수에 반영되었습니다. 같은 문제가 여러 번
                  나와도 감점은 완만하게 늘어나고, 안내 항목은 감점하지 않습니다.
                </small>
              )}
            </div>
            <div className="stats">
              {severities.map((item) => (
                <Stat
                  key={item}
                  label={severityKo[item]}
                  value={count(findings, 'severity', item)}
                  tone={`sev-${item}`}
                />
              ))}
              {confidences.map((item) => (
                <Stat
                  key={item}
                  label={confidenceKo[item]}
                  value={count(findings, 'confidence', item)}
                />
              ))}
              <Stat
                label="확인한 화면"
                value={state?.metrics.pagesScanned ?? 0}
                help="현재 화면과 읽을 수 있는 동일 출처 삽입 화면 수입니다."
              />
              <Stat
                label="통신 요청"
                value={state?.metrics.httpRequests ?? 0}
                help={glossary.HTTP}
              />
              <Stat label="검사 시간" value={`${(duration / 1000).toFixed(1)}초`} />
            </div>
            {state?.analyzerErrors.map((error) => (
              <p className="error" key={error}>
                {error}
              </p>
            ))}
            <section className="recent card">
              <h2>먼저 확인할 사항</h2>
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
                  {state?.phase === 'Analyzing' || state?.phase === 'Reloading'
                    ? '검사 결과를 모으고 있습니다…'
                    : '검사를 실행하면 현재 사이트 상태를 알기 쉽게 정리합니다. 문제가 없다는 결과가 보안 전체를 보장하지는 않습니다.'}
                </p>
              )}
            </section>
          </section>
        )}
        {(view === 'findings' || view === 'errors') && (
          <section className="list-view">
            <div className="filters">
              <input
                placeholder="제목, 설명, 주소 검색…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as Severity | 'All')}
              >
                <option value="All">모든 중요도</option>
                {severities.map((item) => (
                  <option key={item} value={item}>
                    {severityKo[item]}
                  </option>
                ))}
              </select>
              <select
                value={confidence}
                onChange={(e) => setConfidence(e.target.value as Confidence | 'All')}
              >
                <option value="All">모든 확인 정도</option>
                {confidences.map((item) => (
                  <option key={item} value={item}>
                    {confidenceKo[item]}
                  </option>
                ))}
              </select>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FindingCategory | 'All')}
              >
                <option value="All">모든 분야</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {categoryKo[item]}
                  </option>
                ))}
              </select>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as 'severity' | 'newest')}
              >
                <option value="severity">중요도순</option>
                <option value="newest">최근 발견순</option>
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
              {!filtered.length && <p className="empty">조건에 맞는 발견 사항이 없습니다.</p>}
            </div>
          </section>
        )}
        {view === 'network' && (
          <section className="network-view card">
            <div className="redirect-section">
              <h2>주소 이동 흐름</h2>
              {redirects.length ? (
                redirects.slice(-20).map((record) => (
                  <div className="redirect-chain" key={record.requestId}>
                    <span title={record.url}>{record.url}</span>
                    <b>→ {record.status}</b>
                    <span title={record.redirectUrl}>{record.redirectUrl}</span>
                  </div>
                ))
              ) : (
                <p className="muted">확인된 주소 이동이 없습니다.</p>
              )}
            </div>
            <div className="network-head">
              <span>방식</span>
              <span>상태</span>
              <span>주소</span>
              <span>파일 종류</span>
              <span>시간</span>
              <span>전송량</span>
            </div>
            {state?.networkRecords.length ? (
              <>
                {state.metrics.httpRequests > state.networkRecords.length && (
                  <p className="muted">
                    전체 {state.metrics.httpRequests.toLocaleString()}건 중 최근{' '}
                    {state.networkRecords.length.toLocaleString()}건을 표시합니다. 전체 목록은
                    보고서로 저장해 확인하세요.
                  </p>
                )}
                <NetworkGrid records={state.networkRecords} />
              </>
            ) : (
              <p className="empty">
                이 화면을 연 상태에서 페이지를 이동하거나 ‘새로고침 후 검사’를 실행하세요.
              </p>
            )}
          </section>
        )}
        {view === 'performance' && (
          <section className="performance">
            <div className="stats">
              {Object.entries(state?.metrics.navigation ?? {}).map(([key, value]) => (
                <Stat
                  key={key}
                  label={key.toUpperCase()}
                  help={glossary[key.toUpperCase()]}
                  value={
                    typeof value === 'number'
                      ? key === 'cls'
                        ? value.toFixed(3)
                        : `${Math.round(value)} ms`
                      : '측정 안 됨'
                  }
                />
              ))}
            </div>
            <div className="card vitals-timeline">
              <h2>사용 중 변화 기록</h2>
              <p className="muted">
                페이지가 보이는 동안 2초마다 주요 표시 속도와 반응성을 기록합니다.
              </p>
              {(state?.metrics.webVitalsHistory ?? []).slice(-30).map((item) => (
                <div className="vitals-row" key={`${item.observedAt}:${item.final}`}>
                  <time>{new Date(item.observedAt).toLocaleTimeString('ko-KR')}</time>
                  <span>LCP {item.lcp ? `${Math.round(item.lcp)}ms` : '—'}</span>
                  <span>CLS {item.cls?.toFixed(3) ?? '—'}</span>
                  <span>INP {item.inp ? `${Math.round(item.inp)}ms` : '—'}</span>
                  <b>{item.final ? '최종' : item.visibility === 'visible' ? '표시 중' : '숨김'}</b>
                </div>
              ))}
              {!state?.metrics.webVitalsHistory?.length && (
                <p className="empty">아직 시간별 측정값이 없습니다.</p>
              )}
            </div>
          </section>
        )}
        {view === 'settings' && (
          <SettingsView settings={settings} findings={allFindings} onSave={saveSettings} />
        )}
      </main>
      {selected && (
        <Detail
          finding={selected}
          onClose={() => setSelected(undefined)}
          onSuppress={() => {
            void saveSettings({
              ...settings,
              suppressedRuleIds: [...settings.suppressedRuleIds, selected.ruleId],
            });
            setSelected(undefined);
          }}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Panel />);
