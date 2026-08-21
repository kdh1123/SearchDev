import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { calculateHealth } from '../core/health';
import { defaultRuleSettings, visibleFindings } from '../core/settings';
import {
  emptyFilterState,
  filterFindings,
  sortFindings,
  type FindingFilterState,
  type FindingSort,
} from '../core/filters';
import { downloadReport } from '../reporting/export';
import type { Finding, FindingCategory, RuleSettings, ScanState } from '../types/finding';
import { categories, severities } from '../types/finding';
import type { RuntimeResponse } from '../types/messages';
import {
  categoryKo,
  confidenceKo,
  localizeFinding,
  phaseKo,
  ruleLabelKo,
  severityExplanation,
  severityKo,
} from '../ui/korean';
import { benefitText, locationText, plainCopyText, technicalCopyText } from '../ui/findingText';
import { formatCount, formatDateTime, formatDuration } from '../ui/format';
import { Button } from '../ui/components/Button';
import { Icon } from '../ui/components/Icon';
import { EmptyState, FilterSelect, SearchField, SegmentedControl } from '../ui/components/Controls';
import { OverflowMenu, type MenuItem } from '../ui/components/Menu';
import { NoticeStack, useNotices } from '../ui/components/Notices';
import { useUiPreferences } from '../ui/hooks/useUiPreferences';
import { useCopy } from '../ui/hooks/useCopy';
import { useDebouncedValue } from '../ui/hooks/useDebouncedValue';
import '../ui/base.css';
import '../ui/components/components.css';
import './results.css';

const tabId = Number(new URLSearchParams(location.search).get('tabId'));
/** 한 번에 그리는 최대 항목 수. 결과가 아주 많아도 페이지가 멈추지 않게 합니다. */
const pageSize = 200;

const reportFormats: Array<{ id: 'html' | 'md' | 'json' | 'sarif'; label: string; who: string }> = [
  { id: 'html', label: '읽기 쉬운 HTML', who: '보고용으로 그대로 전달하기 좋습니다' },
  { id: 'md', label: '마크다운', who: '이슈나 위키에 붙여 넣을 때' },
  { id: 'json', label: 'JSON', who: '다른 도구로 다시 가공할 때' },
  { id: 'sarif', label: 'SARIF', who: 'GitHub 등 코드 검사 도구용' },
];

function FindingCard({
  finding,
  isNew,
  open,
  viewMode,
  onCopy,
}: {
  finding: Finding;
  isNew: boolean;
  open: boolean;
  viewMode: 'simple' | 'developer';
  onCopy: (text: string, label: string) => void;
}): React.JSX.Element {
  const shown = localizeFinding(finding);
  return (
    <details className="plain-finding card" open={open}>
      <summary>
        <span className={`pill pill-sev-${finding.severity}`}>{severityKo[finding.severity]}</span>
        <strong>{shown.title}</strong>
        <span className="finding-meta">
          <span className="pill">{confidenceKo[finding.confidence]}</span>
          <span className="muted">{categoryKo[finding.category]}</span>
          <span className={isNew ? 'tag-new' : 'muted'}>{isNew ? '새 문제' : '기존 문제'}</span>
        </span>
      </summary>
      <div className="finding-explanation">
        <section>
          <h3>무엇이 문제인가요?</h3>
          <p>{shown.description}</p>
        </section>
        <section>
          <h3>왜 확인해야 하나요?</h3>
          <p>{shown.whyItMatters}</p>
        </section>
        <section>
          <h3>고치면 무엇이 좋아지나요?</h3>
          <p>{benefitText(finding)}</p>
        </section>
        <section>
          <h3>현재 위험 정도</h3>
          <p>
            <strong className={`sev-${finding.severity}`}>{severityKo[finding.severity]}</strong> —{' '}
            {severityExplanation[finding.severity]}
          </p>
        </section>
        <section>
          <h3>개발자에게 요청할 내용</h3>
          <p>{shown.recommendation}</p>
        </section>
        <section>
          <h3>확인 근거</h3>
          <p className="wrap">{finding.evidence.summary}</p>
          <small className="muted">
            {confidenceKo[finding.confidence]} 근거이며 취약점으로 과장하지 않습니다.
          </small>
        </section>
        {viewMode === 'developer' && (
          <section className="finding-technical">
            <h3>기술 정보</h3>
            <dl>
              <div>
                <dt>규칙</dt>
                <dd className="mono wrap">{finding.ruleId}</dd>
              </div>
              <div>
                <dt>위치</dt>
                <dd className="mono wrap">{locationText(finding)}</dd>
              </div>
              {finding.selector && (
                <div>
                  <dt>화면 요소</dt>
                  <dd className="mono wrap">{finding.selector}</dd>
                </div>
              )}
              <div>
                <dt>지문 · 발생</dt>
                <dd className="mono">
                  {finding.fingerprint} · {finding.occurrences}회
                </dd>
              </div>
            </dl>
            {finding.evidence.snippet && <pre className="wrap">{finding.evidence.snippet}</pre>}
          </section>
        )}
      </div>
      <footer className="finding-actions">
        <Button size="sm" onClick={() => onCopy(plainCopyText(finding), '쉬운 설명')}>
          <Icon name="copy" size={13} /> 쉬운 설명 복사
        </Button>
        {viewMode === 'developer' && (
          <Button size="sm" onClick={() => onCopy(technicalCopyText(finding), '기술 정보')}>
            <Icon name="copy" size={13} /> 기술 정보 복사
          </Button>
        )}
      </footer>
    </details>
  );
}

function Results(): React.JSX.Element {
  const [state, setState] = useState<ScanState>();
  const [settings, setSettings] = useState<RuleSettings>(defaultRuleSettings);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [filters, setFilters] = useState<FindingFilterState>(emptyFilterState);
  const [sort, setSort] = useState<FindingSort>('severity');
  const [expandAll, setExpandAll] = useState<boolean | null>(null);
  const [limit, setLimit] = useState(pageSize);
  const { notices, push, dismiss } = useNotices();
  const copy = useCopy(useCallback((tone, message) => push(tone, message), [push]));
  const { preferences, update } = useUiPreferences();

  const refresh = useCallback(async (): Promise<void> => {
    if (!Number.isInteger(tabId) || tabId < 0) {
      setError(
        '결과를 불러올 탭 정보가 올바르지 않습니다. 팝업의 “결과 자세히 보기”로 다시 열어 주세요.',
      );
      setReady(true);
      return;
    }
    try {
      const [stateResponse, settingsResponse] = (await Promise.all([
        chrome.runtime.sendMessage({ type: 'GET_STATE', tabId }),
        chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }),
      ])) as [RuntimeResponse, RuntimeResponse];
      if (stateResponse.ok) {
        setState(stateResponse.state);
        setError('');
      } else setError(stateResponse.error);
      if (settingsResponse.ok && settingsResponse.settings) setSettings(settingsResponse.settings);
    } catch {
      setError('확장 프로그램과 연결하지 못했습니다. 탭을 닫았다 다시 열어 주세요.');
    } finally {
      setReady(true);
    }
  }, []);

  const running = state?.phase === 'Analyzing' || state?.phase === 'Reloading';
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), running ? 1_000 : 5_000);
    return () => window.clearInterval(timer);
  }, [refresh, running]);

  // 인쇄물에는 접힌 항목이나 잘린 항목이 빠지면 안 되므로 인쇄 직전에 모두 펼쳐 표시합니다.
  useEffect(() => {
    const expand = (): void => {
      setExpandAll(true);
      setLimit(Number.MAX_SAFE_INTEGER);
    };
    window.addEventListener('beforeprint', expand);
    return () => window.removeEventListener('beforeprint', expand);
  }, []);

  const suppressed = useMemo(
    () => new Set(settings.suppressedRuleIds),
    [settings.suppressedRuleIds],
  );
  const baseline = useMemo(
    () => new Set(settings.baselineFingerprints),
    [settings.baselineFingerprints],
  );
  // 목록은 기준선 항목까지 보여 주되, 점수는 팝업·패널과 동일하게 기준선을 제외하고 계산합니다.
  const listed = useMemo(
    () => (state?.findings ?? []).filter((finding) => !suppressed.has(finding.ruleId)),
    [state?.findings, suppressed],
  );
  const scored = useMemo(
    () => visibleFindings(state?.findings ?? [], settings),
    [state?.findings, settings],
  );
  const health = calculateHealth(state, scored);

  const debouncedQuery = useDebouncedValue(filters.query, 200);
  const effective = useMemo(
    () => ({ ...filters, query: debouncedQuery }),
    [filters, debouncedQuery],
  );
  const filterContext = useMemo(() => ({ baseline }), [baseline]);
  const ordered = useMemo(
    () => sortFindings(filterFindings(listed, effective, filterContext), sort),
    [listed, effective, filterContext, sort],
  );
  const shownFindings = useMemo(() => ordered.slice(0, limit), [ordered, limit]);
  useEffect(() => setLimit(pageSize), [effective, sort]);

  const count = (category: FindingCategory): number =>
    listed.filter((finding) => finding.category === category).length;
  const important = listed.filter(
    (finding) => finding.severity === 'Critical' || finding.severity === 'High',
  ).length;
  const newCount = listed.filter((finding) => !baseline.has(finding.fingerprint)).length;
  const resolvedCount = useMemo(() => {
    const current = new Set(listed.map((finding) => finding.fingerprint));
    return [...baseline].filter((fingerprint) => !current.has(fingerprint)).length;
  }, [baseline, listed]);
  const priorities = useMemo(
    () =>
      sortFindings(
        listed.filter((finding) => finding.severity !== 'Info'),
        'severity',
      ).slice(0, 5),
    [listed],
  );

  const summaryText = useMemo(
    () =>
      [
        `SearchDev 검사 요약`,
        `대상: ${state?.targetUrl ?? '-'}`,
        `검사 시각: ${formatDateTime(state?.metrics.startedAt)}`,
        `사이트 건강 점수: ${health.score ?? '-'} (${health.label})`,
        `중요 문제 ${important}건 · 전체 ${listed.length}건 · 새 문제 ${newCount}건 · 해결된 문제 ${resolvedCount}건`,
        '',
        '먼저 확인할 항목',
        ...priorities.map(
          (finding, index) =>
            `${index + 1}. [${severityKo[finding.severity]}] ${localizeFinding(finding).title} — ${
              localizeFinding(finding).recommendation
            }`,
        ),
        '',
        '이 결과는 우선순위를 돕는 참고 정보이며, 문제가 없다는 결과가 보안을 보장하지는 않습니다.',
      ].join('\n'),
    [state, health, important, listed.length, newCount, resolvedCount, priorities],
  );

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

  if (!ready)
    return (
      <main className="results-page">
        <p className="muted">검사 결과를 불러오는 중입니다…</p>
      </main>
    );

  return (
    <main className="results-page">
      <header className="results-header">
        <div>
          <span className="eyebrow">
            <Icon name="shield" size={13} /> 읽기 전용 · 내 컴퓨터에서 처리
          </span>
          <h1>SearchDev 검사 결과</h1>
          <p className="mono wrap">{state?.targetUrl ?? '검사 결과가 없습니다'}</p>
          {state && (
            <p className="muted run-line">
              {formatDateTime(state.metrics.startedAt)} · 확인한 화면{' '}
              {formatCount(state.metrics.pagesScanned)}개 · 통신 요청{' '}
              {formatCount(state.metrics.httpRequests)}건 · 걸린 시간{' '}
              {formatDuration(
                state.metrics.startedAt
                  ? (state.metrics.completedAt ?? Date.now()) - state.metrics.startedAt
                  : undefined,
              )}
            </p>
          )}
        </div>
        <div className="results-actions no-print">
          <span className={`status ${state?.phase ?? 'Stopped'}`}>
            {state ? phaseKo[state.phase] : '검사 대기'}
          </span>
          <SegmentedControl
            label="보기 방식"
            size="sm"
            value={preferences.viewMode}
            onChange={(viewMode) => update({ viewMode })}
            options={[
              { value: 'simple', label: '쉬운 보기' },
              { value: 'developer', label: '개발자 보기' },
            ]}
          />
          <Button onClick={() => void copy(summaryText, '요약')}>
            <Icon name="copy" /> 요약 복사
          </Button>
          <Button
            onClick={() => {
              setExpandAll(true);
              setLimit(Number.MAX_SAFE_INTEGER);
              window.setTimeout(() => window.print(), 50);
            }}
          >
            <Icon name="download" /> 인쇄 · PDF
          </Button>
          <OverflowMenu label="보고서 저장" icon="download" items={reportItems} />
        </div>
      </header>

      {error && (
        <p className="result-error" role="alert">
          <Icon name="error" /> {error}
        </p>
      )}

      {!state ? (
        <EmptyState
          icon="info"
          title="표시할 검사 결과가 없습니다"
          description="툴바의 SearchDev 아이콘을 눌러 검사를 실행한 뒤 “결과 자세히 보기”로 다시 열어 주세요."
        />
      ) : (
        <>
          <section className="result-summary" aria-label="핵심 요약">
            <article className="result-score card">
              <span>사이트 건강 점수</span>
              <strong className="numeric">{health.score ?? '—'}</strong>
              <p>{health.label} · 우선순위 참고 점수이며 공식 보안 인증이 아닙니다.</p>
              {health.topFactors.length > 0 && (
                <div className="score-causes">
                  <h2>점수를 가장 많이 낮춘 항목</h2>
                  <ul>
                    {health.topFactors.map((factor) => (
                      <li key={factor.ruleId}>
                        <span>{ruleLabelKo(factor.ruleId, factor.category)}</span>
                        <small className="muted numeric">{formatCount(factor.count)}곳</small>
                        <b className="numeric">-{factor.deduction}</b>
                      </li>
                    ))}
                  </ul>
                  <small className="muted">
                    같은 문제가 여러 번 나와도 감점은 완만하게 늘어나고, 안내 수준 항목은 감점하지
                    않습니다. 위 항목부터 해결하면 점수가 가장 크게 올라갑니다.
                  </small>
                </div>
              )}
            </article>
            <div className="result-stats">
              <article className="card">
                <strong className="numeric">{formatCount(important)}</strong>
                <span>중요 문제</span>
              </article>
              <article className="card">
                <strong className="numeric">{formatCount(listed.length)}</strong>
                <span>전체 발견</span>
              </article>
              <article className="card">
                <strong className="numeric">{formatCount(newCount)}</strong>
                <span>새 문제</span>
              </article>
              <article className="card">
                <strong className="numeric">{formatCount(listed.length - newCount)}</strong>
                <span>기존 문제</span>
              </article>
              <article className="card">
                <strong className="numeric">{formatCount(resolvedCount)}</strong>
                <span>해결된 문제</span>
              </article>
              <article className="card">
                <strong className="numeric">{formatCount(count('Errors'))}</strong>
                <span>오류</span>
              </article>
            </div>
          </section>

          {baseline.size > 0 && (
            <p className="baseline-note card">
              <Icon name="info" /> 이 사이트에는 기준선 {formatCount(baseline.size)}건이 저장되어
              있습니다. “새 문제”는 기준선에 없던 항목, “기존 문제”는 기준선에 이미 있던 항목,
              “해결된 문제”는 기준선에 있었지만 이번에 발견되지 않은 항목입니다. 점수는 기존 문제를
              제외하고 계산합니다.
            </p>
          )}

          <section className="priority-section" aria-label="먼저 해결할 항목">
            <h2>먼저 해결할 항목</h2>
            {priorities.length ? (
              <ol className="priority-cards">
                {priorities.map((finding) => {
                  const shown = localizeFinding(finding);
                  return (
                    <li key={finding.id} className="card">
                      <div className="priority-head">
                        <span className={`pill pill-sev-${finding.severity}`}>
                          {severityKo[finding.severity]}
                        </span>
                        <strong>{shown.title}</strong>
                      </div>
                      <p>{shown.recommendation}</p>
                      <small className="muted">{benefitText(finding)}</small>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <EmptyState
                icon="check"
                title="지금 우선 조치할 항목이 없습니다"
                description="결과가 없다고 해서 사이트의 보안이나 품질이 완전히 증명된 것은 아닙니다."
              />
            )}
          </section>

          <section className="category-summary card" aria-label="분야별 요약">
            <h2>분야별 결과</h2>
            <ul>
              {categories.map((category) => (
                <li key={category}>
                  <b className="numeric">{formatCount(count(category))}</b>
                  <span>{categoryKo[category]}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="plain-findings" aria-label="전체 발견 사항">
            <header>
              <div>
                <h2>전체 발견 사항</h2>
                <p className="muted">
                  각 항목을 열면 개발자에게 그대로 전달할 요청 내용을 확인할 수 있습니다.
                </p>
              </div>
              <div className="finding-tools no-print">
                <SearchField
                  label="발견 사항 검색"
                  placeholder="검색…"
                  value={filters.query}
                  resultCount={ordered.length}
                  onChange={(query) => setFilters({ ...filters, query })}
                />
                <FilterSelect
                  label="중요도"
                  value={filters.severity}
                  onChange={(value) =>
                    setFilters({ ...filters, severity: value as FindingFilterState['severity'] })
                  }
                  options={[
                    { value: 'All', label: '모든 중요도' },
                    ...severities.map((item) => ({
                      value: item,
                      label: severityKo[item],
                      count: listed.filter((finding) => finding.severity === item).length,
                    })),
                  ]}
                />
                <FilterSelect
                  label="분야"
                  value={filters.category}
                  onChange={(value) =>
                    setFilters({ ...filters, category: value as FindingFilterState['category'] })
                  }
                  options={[
                    { value: 'All', label: '모든 분야' },
                    ...categories.map((item) => ({
                      value: item,
                      label: categoryKo[item],
                      count: count(item),
                    })),
                  ]}
                />
                <FilterSelect
                  label="기준선"
                  value={filters.baseline}
                  onChange={(value) =>
                    setFilters({ ...filters, baseline: value as FindingFilterState['baseline'] })
                  }
                  options={[
                    { value: 'All', label: '새 문제 + 기존 문제' },
                    { value: 'new', label: '새 문제만', count: newCount },
                    { value: 'existing', label: '기존 문제만', count: listed.length - newCount },
                  ]}
                />
                <FilterSelect
                  label="정렬"
                  value={sort}
                  onChange={(value) => setSort(value as FindingSort)}
                  options={[
                    { value: 'severity', label: '중요도순' },
                    { value: 'category', label: '분야별' },
                    { value: 'newest', label: '최근 발견순' },
                  ]}
                />
                <Button size="sm" onClick={() => setExpandAll(true)}>
                  모두 펼치기
                </Button>
                <Button size="sm" onClick={() => setExpandAll(false)}>
                  모두 접기
                </Button>
              </div>
            </header>
            <p className="muted result-count" aria-live="polite">
              {formatCount(listed.length)}건 중 {formatCount(ordered.length)}건 표시
              {ordered.length > shownFindings.length &&
                ` · 우선 ${formatCount(shownFindings.length)}건만 그림`}
            </p>
            {ordered.length ? (
              shownFindings.map((finding) => (
                <FindingCard
                  key={`${finding.id}:${expandAll}`}
                  finding={finding}
                  isNew={!baseline.has(finding.fingerprint)}
                  open={expandAll === true}
                  viewMode={preferences.viewMode}
                  onCopy={(text, label) => void copy(text, label)}
                />
              ))
            ) : (
              <EmptyState
                icon={listed.length ? 'filter' : 'check'}
                title={listed.length ? '조건에 맞는 항목이 없습니다' : '표시할 문제가 없습니다'}
                description={
                  listed.length
                    ? '검색어나 필터를 지우면 전체 목록을 다시 볼 수 있습니다.'
                    : '검사 결과가 사이트의 전체 보안이나 품질을 보장하지는 않습니다.'
                }
                action={
                  listed.length ? (
                    <Button onClick={() => setFilters(emptyFilterState)}>필터 초기화</Button>
                  ) : undefined
                }
              />
            )}
            {ordered.length > shownFindings.length && (
              <div className="result-more no-print">
                <Button onClick={() => setLimit((value) => value + pageSize)}>
                  <Icon name="chevron-down" /> {formatCount(ordered.length - shownFindings.length)}
                  건 더 보기
                </Button>
              </div>
            )}
          </section>

          <footer className="results-footer muted">
            SearchDev는 소유했거나 검사 허가를 받은 사이트만 진단하는 방어용 도구입니다. 모든 처리는
            이 컴퓨터에서만 이루어지며 외부로 전송되지 않습니다.
          </footer>
        </>
      )}
      <NoticeStack notices={notices} dismiss={dismiss} />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Results />);
