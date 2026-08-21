import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Finding, FindingStatus, RuleSettings } from '../types/finding';
import type { RuntimeResponse } from '../types/messages';
import type { CrawlPreview } from '../crawler/sameOriginCrawler';
import { originPattern } from '../messaging/validation';
import { downloadReport } from '../reporting/export';
import { calculateHealth } from '../core/health';
import { emptyFilterState, type FindingFilterState, type FindingSort } from '../core/filters';
import { phaseKo } from '../ui/korean';
import { statusKo } from '../ui/findingText';
import { formatCount } from '../ui/format';
import { Button, IconButton } from '../ui/components/Button';
import { Icon } from '../ui/components/Icon';
import { Dialog } from '../ui/components/Dialog';
import { SegmentedControl } from '../ui/components/Controls';
import { OverflowMenu, type MenuItem } from '../ui/components/Menu';
import { NoticeStack, useNotices } from '../ui/components/Notices';
import { useUiPreferences } from '../ui/hooks/useUiPreferences';
import { useCopy } from '../ui/hooks/useCopy';
import { panelTabId, usePanelData, useVisibleFindings } from './usePanelData';
import { FindingDetail } from './components/FindingDetail';
import { OverviewView } from './views/OverviewView';
import { FindingsView } from './views/FindingsView';
import { NetworkView } from './views/NetworkView';
import { PerformanceView } from './views/PerformanceView';
import { SettingsView, presetCopy } from './views/SettingsView';
import { HistoryView } from './views/HistoryView';
import type { ScanHistoryEntry } from '../background/historyStore';
import '../ui/base.css';
import '../ui/components/components.css';
import './panel.css';

type View = 'overview' | 'findings' | 'errors' | 'network' | 'performance' | 'history' | 'settings';

const views: Array<{ id: View; label: string; short: string }> = [
  { id: 'overview', label: '종합 안내', short: '요약' },
  { id: 'findings', label: '발견 사항', short: '발견' },
  { id: 'errors', label: '오류', short: '오류' },
  { id: 'network', label: '통신 기록', short: '통신' },
  { id: 'performance', label: '속도·반응성', short: '속도' },
  { id: 'history', label: '검사 기록', short: '기록' },
  { id: 'settings', label: '검사 설정', short: '설정' },
];

const reportFormats: Array<{ id: 'html' | 'md' | 'json' | 'sarif'; label: string; who: string }> = [
  { id: 'html', label: 'HTML 문서', who: '비개발자에게 그대로 보내기 좋습니다' },
  { id: 'md', label: '마크다운', who: '이슈 트래커나 위키에 붙여 넣기 좋습니다' },
  { id: 'json', label: 'JSON 데이터', who: '스크립트로 다시 가공할 때 씁니다' },
  { id: 'sarif', label: 'SARIF', who: 'GitHub 등 코드 검사 도구가 읽습니다' },
];

function Panel(): React.JSX.Element {
  const [view, setView] = useState<View>('overview');
  const [selected, setSelected] = useState<Finding>();
  const [visibleOrder, setVisibleOrder] = useState<Finding[]>([]);
  const [filters, setFilters] = useState<FindingFilterState>(emptyFilterState);
  const [sort, setSort] = useState<FindingSort>('severity');
  const [crawlPreview, setCrawlPreview] = useState<CrawlPreview>();
  const [confirmReload, setConfirmReload] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [history, setHistory] = useState<ScanHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const { notices, push, dismiss } = useNotices();
  const notify = useCallback(
    (tone: 'success' | 'error' | 'info' | 'warning', message: string) => push(tone, message),
    [push],
  );
  const copy = useCopy(notify);
  const { preferences, update } = useUiPreferences();
  const { context, state, settings, ready, busy, refresh, setSettings } = usePanelData(
    useCallback((message: string) => push('error', message), [push]),
  );
  const { all, scored, listed, baseline } = useVisibleFindings(
    state,
    settings,
    preferences.showBaselineHidden,
  );
  const health = calculateHealth(state, scored);
  const presetLabel = presetCopy[settings.scanPreset].label;
  const lastImportant = useRef('');

  // 사용자가 지금 무엇을 해야 하는지 한 번씩만 알려 줍니다.
  useEffect(() => {
    let message = '';
    let tone: 'info' | 'warning' = 'info';
    if (context?.supported && !context.permissionGranted) {
      message = '검사를 시작하려면 먼저 이 사이트 접근을 허용해 주세요.';
      tone = 'warning';
    } else if (state?.analyzerErrors.length) {
      message = `일부 항목을 끝까지 확인하지 못했습니다: ${state.analyzerErrors[0]}`;
      tone = 'warning';
    }
    if (message && message !== lastImportant.current) {
      lastImportant.current = message;
      push(tone, message);
    }
  }, [context, state, push]);

  const send = useCallback(async (message: object): Promise<RuntimeResponse> => {
    try {
      return (await chrome.runtime.sendMessage(message)) as RuntimeResponse;
    } catch {
      return { ok: false, error: '확장 프로그램과 연결하지 못했습니다.' };
    }
  }, []);

  const allow = async (): Promise<void> => {
    const pattern = context && originPattern(context.url);
    if (!pattern) return;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    push(
      granted ? 'success' : 'warning',
      granted ? '이 사이트 검사를 허용했습니다.' : '사이트 접근이 허용되지 않았습니다.',
    );
    await refresh();
  };

  const scan = async (): Promise<void> => {
    if (!context || panelTabId === undefined) return;
    setView('overview');
    const response = await send({ type: 'START_SCAN', tabId: panelTabId, url: context.url });
    push(
      response.ok ? 'success' : 'error',
      response.ok ? '현재 화면 분석을 마쳤습니다.' : response.error,
    );
    await refresh();
  };

  const reloadScan = async (): Promise<void> => {
    if (!context || panelTabId === undefined) return;
    const response = await send({ type: 'RESET_SCAN', tabId: panelTabId, url: context.url });
    if (!response.ok) {
      push('error', response.error);
      return;
    }
    setView('overview');
    push('info', '페이지를 새로고침하고 있습니다. 완료되면 자동으로 분석을 시작합니다.');
    chrome.devtools.inspectedWindow.reload({ ignoreCache: true });
  };

  const stop = async (): Promise<void> => {
    if (panelTabId === undefined) return;
    await send({ type: 'STOP_SCAN', tabId: panelTabId });
    push('info', '검사를 중지했습니다.');
    await refresh();
  };

  const prepareCrawl = async (): Promise<void> => {
    if (!context || panelTabId === undefined) return;
    const response = await send({
      type: 'PREVIEW_CRAWL',
      tabId: panelTabId,
      url: context.url,
      maxPages: 30,
      maxDepth: 2,
    });
    if (response.ok && response.crawlPreview) setCrawlPreview(response.crawlPreview);
    else
      push(
        response.ok ? 'info' : 'error',
        response.ok ? '탐색할 링크를 찾지 못했습니다.' : response.error,
      );
  };

  const crawl = async (): Promise<void> => {
    if (!context || panelTabId === undefined) return;
    setCrawlPreview(undefined);
    const response = await send({
      type: 'START_CRAWL',
      tabId: panelTabId,
      url: context.url,
      maxPages: 30,
      maxDepth: 2,
    });
    push(
      response.ok ? 'success' : 'error',
      response.ok ? '사이트 내부 링크 탐색을 마쳤습니다.' : response.error,
    );
    await refresh();
  };

  const enableCookies = async (): Promise<void> => {
    const granted = await chrome.permissions.request({ permissions: ['cookies'] });
    push(
      granted ? 'success' : 'warning',
      granted
        ? '쿠키의 보안 설정 검사를 켰습니다. 쿠키 값은 저장하지 않습니다.'
        : '쿠키 검사 권한이 허용되지 않았습니다.',
    );
    await refresh();
  };

  const toggleAdvancedCapture = async (): Promise<void> => {
    if (panelTabId === undefined || !context?.advancedBuildAvailable) return;
    const response = await send({
      type: context.advancedCaptureActive ? 'STOP_ADVANCED_CAPTURE' : 'START_ADVANCED_CAPTURE',
      tabId: panelTabId,
    });
    push(
      response.ok ? 'success' : 'error',
      response.ok ? (response.message ?? '') : response.error,
    );
    await refresh();
  };

  const saveSettings = useCallback(
    async (next: RuleSettings): Promise<void> => {
      const response = await send({ type: 'UPDATE_SETTINGS', settings: next });
      if (response.ok && response.settings) {
        setSettings(response.settings);
        push('success', '검사 설정을 저장했습니다.');
      } else if (!response.ok) push('error', response.error);
    },
    [send, setSettings, push],
  );

  const suppressRule = useCallback(
    async (finding: Finding): Promise<void> => {
      const previous = settings.suppressedRuleIds;
      const next = { ...settings, suppressedRuleIds: [...previous, finding.ruleId] };
      const response = await send({ type: 'UPDATE_SETTINGS', settings: next });
      if (!response.ok) {
        push('error', response.error);
        return;
      }
      if (response.settings) setSettings(response.settings);
      setSelected(undefined);
      push('info', `“${finding.ruleId}” 규칙을 숨겼습니다.`, {
        label: '실행 취소',
        run: () => {
          void send({
            type: 'UPDATE_SETTINGS',
            settings: { ...next, suppressedRuleIds: previous },
          }).then((undone) => {
            if (undone.ok && undone.settings) setSettings(undone.settings);
          });
        },
      });
    },
    [settings, send, setSettings, push],
  );

  const changeStatus = useCallback(
    async (finding: Finding, status: FindingStatus): Promise<void> => {
      if (panelTabId === undefined) return;
      const response = await send({
        type: 'UPDATE_FINDING_STATUS',
        tabId: panelTabId,
        fingerprints: [finding.fingerprint],
        status,
      });
      if (!response.ok) {
        push('error', response.error);
        return;
      }
      setSelected((current) =>
        current && current.fingerprint === finding.fingerprint ? { ...current, status } : current,
      );
      push('success', `“${statusKo[status]}”으로 표시했습니다.`);
      await refresh();
    },
    [send, push, refresh],
  );

  const highlight = useCallback(
    async (finding: Finding): Promise<void> => {
      if (!finding.selector || panelTabId === undefined) return;
      const response = await send({
        type: 'HIGHLIGHT_ELEMENT',
        tabId: panelTabId,
        selector: finding.selector,
      });
      push(
        response.ok ? 'success' : 'error',
        response.ok ? (response.message ?? '화면에서 해당 요소를 표시했습니다.') : response.error,
      );
    },
    [send, push],
  );

  const move = useCallback(
    (delta: number) => {
      if (!visibleOrder.length) return;
      const index = selected ? visibleOrder.findIndex((finding) => finding.id === selected.id) : -1;
      const next = visibleOrder[(index + delta + visibleOrder.length) % visibleOrder.length];
      if (next) setSelected(next);
    },
    [visibleOrder, selected],
  );

  // 키보드 단축키. 입력 중에는 동작하지 않습니다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === '/') {
        event.preventDefault();
        setView((current) =>
          current === 'findings' || current === 'errors' ? current : 'findings',
        );
        window.setTimeout(
          () => document.querySelector<HTMLInputElement>('.sd-search input')?.focus(),
          0,
        );
      } else if (event.key === '?') {
        event.preventDefault();
        setShowShortcuts(true);
      } else if (event.key === 'j') move(1);
      else if (event.key === 'k') move(-1);
      else if (event.key === 'r' && context?.permissionGranted) void scan();
      else if (event.key >= '1' && event.key <= '6') {
        const target = views[Number(event.key) - 1];
        if (target) setView(target.id);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const historyOrigin = context?.origin ?? '';
  const loadHistory = useCallback(async (): Promise<void> => {
    if (!historyOrigin) return;
    setHistoryLoading(true);
    const response = await send({ type: 'GET_SCAN_HISTORY', origin: historyOrigin });
    if (response.ok) setHistory(response.history ?? []);
    else push('error', response.error);
    setHistoryLoading(false);
  }, [historyOrigin, send, push]);

  // 기록 화면을 열 때와 검사가 끝났을 때만 조회합니다.
  useEffect(() => {
    if (view === 'history') void loadHistory();
  }, [view, loadHistory, state?.metrics.completedAt]);

  const deleteHistory = useCallback(
    async (origin?: string): Promise<void> => {
      const response = await send({ type: 'DELETE_SCAN_HISTORY', origin });
      if (!response.ok) {
        push('error', response.error);
        return;
      }
      push('success', `검사 기록 ${formatCount(response.deleted ?? 0)}건을 삭제했습니다.`);
      await loadHistory();
    },
    [send, push, loadHistory],
  );

  const errorCount = listed.filter((finding) => finding.category === 'Errors').length;
  const selectedIndex = selected
    ? visibleOrder.findIndex((finding) => finding.id === selected.id)
    : -1;

  const menuItems: MenuItem[] = [
    {
      id: 'reload',
      label: '새로고침 후 검사',
      description: '페이지를 새로 불러오며 통신 기록을 처음부터 모읍니다',
      disabled: !context?.permissionGranted,
      disabledReason: '먼저 이 사이트 접근을 허용해 주세요.',
      run: () => setConfirmReload(true),
    },
    {
      id: 'crawl',
      label: '사이트 내부 탐색',
      description: '같은 사이트의 링크를 읽기만 하며 둘러봅니다',
      disabled: !context?.permissionGranted,
      disabledReason: '먼저 이 사이트 접근을 허용해 주세요.',
      run: () => void prepareCrawl(),
    },
    {
      id: 'cookies',
      label: context?.cookiePermissionGranted
        ? '쿠키 보안 설정 검사 (켜짐)'
        : '쿠키 보안 설정 검사',
      description: '별도 권한을 요청하며 쿠키 값은 저장하지 않습니다',
      disabled: !context?.permissionGranted || context.cookiePermissionGranted,
      disabledReason: context?.cookiePermissionGranted
        ? '이미 켜져 있습니다.'
        : '먼저 이 사이트 접근을 허용해 주세요.',
      run: () => void enableCookies(),
    },
    ...(context?.advancedBuildAvailable
      ? [
          {
            id: 'advanced',
            label: context.advancedCaptureActive ? '고급 통신 분석 중지' : '고급 통신 분석 시작',
            description: '고급 로컬 빌드에서만 사용할 수 있습니다',
            run: () => void toggleAdvancedCapture(),
          },
        ]
      : []),
    {
      id: 'shortcuts',
      label: '키보드 단축키 보기',
      run: () => setShowShortcuts(true),
    },
  ];

  const reportItems: MenuItem[] = reportFormats.map((format) => ({
    id: format.id,
    label: format.label,
    description: format.who,
    disabled: !state,
    disabledReason: '먼저 검사를 실행해 주세요.',
    run: () => {
      if (state) downloadReport(state, format.id, settings);
    },
  }));

  return (
    <div className="shell">
      <a className="skip-link" href="#panel-main">
        본문으로 건너뛰기
      </a>
      <header className="topbar">
        <div className="topbar-brand">
          <IconButton
            label={navOpen ? '메뉴 닫기' : '메뉴 열기'}
            className="nav-toggle"
            aria-expanded={navOpen}
            onClick={() => setNavOpen((value) => !value)}
          >
            <Icon name="menu" />
          </IconButton>
          <span className="brand-mark" aria-hidden="true">
            SD
          </span>
          <strong>SearchDev</strong>
          <span className={`status ${state?.phase ?? 'Stopped'}`}>
            {state ? phaseKo[state.phase] : '검사 대기'}
          </span>
        </div>
        <div className="topbar-actions">
          <SegmentedControl
            label="보기 방식"
            size="sm"
            value={preferences.viewMode}
            onChange={(viewMode) => update({ viewMode })}
            options={[
              { value: 'simple', label: '쉬운 보기', hint: '쉬운 한국어와 우선 조치 위주' },
              { value: 'developer', label: '개발자 보기', hint: '규칙 ID와 기술 정보 표시' },
            ]}
          />
          {!context?.permissionGranted && (
            <Button
              variant="primary"
              disabled={!context?.supported}
              disabledReason="브라우저 내부 화면은 검사할 수 없습니다."
              onClick={() => void allow()}
            >
              <Icon name="shield" /> <span className="btn-label">이 사이트 허용</span>
            </Button>
          )}
          <Button
            variant="primary"
            loading={busy}
            disabled={!context?.permissionGranted || busy}
            disabledReason={
              context?.permissionGranted
                ? '검사가 진행 중입니다.'
                : '먼저 이 사이트 접근을 허용해 주세요.'
            }
            onClick={() => void scan()}
          >
            <Icon name="play" /> <span className="btn-label">{presetLabel}</span>
          </Button>
          <Button
            variant="danger"
            disabled={!state || state.phase === 'Stopped'}
            disabledReason="진행 중인 검사가 없습니다."
            onClick={() => void stop()}
          >
            <Icon name="stop" /> <span className="btn-label">중지</span>
          </Button>
          <OverflowMenu label="보고서" icon="download" items={reportItems} />
          <OverflowMenu items={menuItems} />
        </div>
      </header>

      <div className="body">
        <nav className={`sidebar ${navOpen ? 'is-open' : ''}`} aria-label="화면 이동">
          <ul>
            {views.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={view === item.id ? 'is-active' : ''}
                  aria-current={view === item.id ? 'page' : undefined}
                  onClick={() => {
                    setView(item.id);
                    setNavOpen(false);
                  }}
                >
                  <span className="nav-label">{item.label}</span>
                  <span className="nav-short" aria-hidden="true">
                    {item.short}
                  </span>
                  {(item.id === 'findings' || item.id === 'errors') && (
                    <small className="numeric">
                      {formatCount(item.id === 'findings' ? listed.length : errorCount)}
                    </small>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <div className="scope">
            <span className="muted">검사 허용 범위</span>
            <strong className="truncate" title={context?.origin}>
              {context?.origin || '검사할 웹사이트 없음'}
            </strong>
            <small className="muted">기본은 읽기 전용 · 내 컴퓨터에서 처리</small>
          </div>
        </nav>

        <main className="workspace" id="panel-main" tabIndex={-1}>
          <h1 className="visually-hidden">
            SearchDev {views.find((item) => item.id === view)?.label}
          </h1>
          {!ready ? (
            <p className="muted">검사 정보를 불러오는 중입니다…</p>
          ) : (
            <>
              {view === 'overview' && (
                <OverviewView
                  state={state}
                  context={context}
                  health={health}
                  findings={listed}
                  baseline={baseline}
                  viewMode={preferences.viewMode}
                  presetLabel={presetLabel}
                  onSelect={setSelected}
                  onScan={() => void scan()}
                  onAllow={() => void allow()}
                  onOpenFindings={() => setView('findings')}
                />
              )}
              {(view === 'findings' || view === 'errors') && (
                <FindingsView
                  findings={listed}
                  baseline={baseline}
                  filters={filters}
                  setFilters={setFilters}
                  sort={sort}
                  setSort={setSort}
                  selected={selected}
                  onSelect={setSelected}
                  onVisibleChange={setVisibleOrder}
                  preferences={preferences}
                  updatePreferences={update}
                  searchRef={listRef}
                  errorsOnly={view === 'errors'}
                  suppressedCount={settings.suppressedRuleIds.length}
                  onOpenSettings={() => setView('settings')}
                  onNotify={notify}
                />
              )}
              {view === 'network' && (
                <NetworkView state={state} viewMode={preferences.viewMode} onCopy={copy} />
              )}
              {view === 'performance' && (
                <PerformanceView state={state} viewMode={preferences.viewMode} />
              )}
              {view === 'history' && (
                <HistoryView
                  origin={historyOrigin}
                  history={history}
                  loading={historyLoading}
                  findings={listed}
                  hasCurrentScan={Boolean(state)}
                  onSelect={(finding) => {
                    setVisibleOrder([finding]);
                    setSelected(finding);
                  }}
                  onDelete={deleteHistory}
                  onRefresh={() => void loadHistory()}
                />
              )}
              {view === 'settings' && (
                <SettingsView
                  settings={settings}
                  findings={scored}
                  preferences={preferences}
                  updatePreferences={update}
                  onSave={saveSettings}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>

      {selected && (
        <FindingDetail
          finding={selected}
          viewMode={preferences.viewMode}
          isNew={!baseline.has(selected.fingerprint)}
          position={{
            index: selectedIndex >= 0 ? selectedIndex : 0,
            total: visibleOrder.length || 1,
          }}
          canHighlight={Boolean(context?.permissionGranted)}
          onClose={() => setSelected(undefined)}
          onPrevious={() => move(-1)}
          onNext={() => move(1)}
          onCopy={(text, label) => void copy(text, label)}
          onStatusChange={(status) => void changeStatus(selected, status)}
          onSuppress={() => void suppressRule(selected)}
          onHighlight={() => void highlight(selected)}
        />
      )}

      <Dialog
        open={confirmReload}
        title="페이지를 새로고침하고 처음부터 기록할까요?"
        confirmLabel="새로고침 후 검사"
        onClose={() => setConfirmReload(false)}
        onConfirm={() => {
          setConfirmReload(false);
          void reloadScan();
        }}
      >
        <p>
          {context?.origin} 페이지를 다시 불러오면서 첫 요청부터 통신을 기록합니다. 지금 작성 중인
          내용이 있다면 사라질 수 있습니다.
        </p>
      </Dialog>

      <Dialog
        open={Boolean(crawlPreview)}
        title="사이트 내부 탐색을 시작할까요?"
        confirmLabel="확인하고 탐색 시작"
        onClose={() => setCrawlPreview(undefined)}
        onConfirm={() => void crawl()}
      >
        <p>
          현재 화면에서 찾은 링크를 미리 분류했습니다. GET 요청만 사용하고 같은 사이트 안에서만
          이동하며, 최대 30페이지 · 초당 2회로 제한됩니다. 언제든 “중지”를 누를 수 있습니다.
        </p>
        <div className="crawl-columns">
          <section>
            <h3>방문 예정 ({crawlPreview?.included.length ?? 0})</h3>
            <ul>
              {crawlPreview?.included.map((url) => (
                <li className="mono wrap" key={url}>
                  {url}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>제외 주소 ({crawlPreview?.excluded.length ?? 0})</h3>
            <ul>
              {crawlPreview?.excluded.map((item) => (
                <li key={`${item.url}:${item.reason}`}>
                  <span className="mono wrap">{item.url}</span>
                  <small className="muted"> — {item.reason}</small>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Dialog>

      <Dialog
        open={showShortcuts}
        title="키보드 단축키"
        cancelLabel="닫기"
        onClose={() => setShowShortcuts(false)}
      >
        <dl className="shortcut-list">
          <div>
            <dt>
              <kbd>1</kbd>–<kbd>7</kbd>
            </dt>
            <dd>화면 이동 (요약 · 발견 · 오류 · 통신 · 속도 · 기록 · 설정)</dd>
          </div>
          <div>
            <dt>
              <kbd>/</kbd>
            </dt>
            <dd>발견 사항 검색으로 이동</dd>
          </div>
          <div>
            <dt>
              <kbd>j</kbd> / <kbd>k</kbd>
            </dt>
            <dd>다음 · 이전 발견 사항</dd>
          </div>
          <div>
            <dt>
              <kbd>r</kbd>
            </dt>
            <dd>검사 다시 실행</dd>
          </div>
          <div>
            <dt>
              <kbd>Esc</kbd>
            </dt>
            <dd>열려 있는 상세 패널이나 대화 상자 닫기</dd>
          </div>
          <div>
            <dt>
              <kbd>?</kbd>
            </dt>
            <dd>이 도움말 열기</dd>
          </div>
        </dl>
      </Dialog>

      <NoticeStack notices={notices} dismiss={dismiss} />
      <span className="visually-hidden" aria-live="polite">
        발견 사항 {formatCount(listed.length)}건, 전체 {formatCount(all.length)}건
      </span>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Panel />);
