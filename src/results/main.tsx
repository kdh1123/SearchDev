import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { calculateHealth } from '../core/health';
import { defaultRuleSettings, visibleFindings } from '../core/settings';
import { downloadReport } from '../reporting/export';
import type { FindingCategory, RuleSettings, ScanState } from '../types/finding';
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
import '../ui/base.css';
import './results.css';

const tabId = Number(new URLSearchParams(location.search).get('tabId'));

function Results(): React.JSX.Element {
  const [state, setState] = useState<ScanState>();
  const [settings, setSettings] = useState<RuleSettings>(defaultRuleSettings);
  const [error, setError] = useState('');
  const refresh = useCallback(async (): Promise<void> => {
    if (!Number.isInteger(tabId) || tabId < 0) {
      setError('결과를 불러올 탭 정보가 올바르지 않습니다. 팝업에서 다시 열어 주세요.');
      return;
    }
    const [stateResponse, settingsResponse] = (await Promise.all([
      chrome.runtime.sendMessage({ type: 'GET_STATE', tabId }),
      chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }),
    ])) as [RuntimeResponse, RuntimeResponse];
    if (stateResponse.ok) setState(stateResponse.state);
    else setError(stateResponse.error);
    if (settingsResponse.ok && settingsResponse.settings) setSettings(settingsResponse.settings);
  }, []);
  const running = state?.phase === 'Analyzing' || state?.phase === 'Reloading';
  useEffect(() => {
    void refresh();
    // 검사가 끝나면 갱신 간격을 늘려 불필요한 통신을 줄입니다.
    const timer = window.setInterval(() => void refresh(), running ? 1_000 : 5_000);
    return () => window.clearInterval(timer);
  }, [refresh, running]);

  const findings = useMemo(() => {
    const suppressed = new Set(settings.suppressedRuleIds);
    return (state?.findings ?? []).filter((finding) => !suppressed.has(finding.ruleId));
  }, [settings.suppressedRuleIds, state?.findings]);
  // 점수는 팝업·패널과 동일하게 기준선까지 제외한 목록으로 계산합니다.
  const scored = useMemo(
    () => visibleFindings(state?.findings ?? [], settings),
    [state?.findings, settings],
  );
  const ordered = useMemo(
    () =>
      [...findings].sort(
        (left, right) => severities.indexOf(left.severity) - severities.indexOf(right.severity),
      ),
    [findings],
  );
  const health = calculateHealth(state, scored);
  // 기준선 지문은 최대 5만 건까지 저장될 수 있으므로 매 항목마다 배열을 훑지 않습니다.
  const baseline = useMemo(
    () => new Set(settings.baselineFingerprints),
    [settings.baselineFingerprints],
  );
  const count = (category: FindingCategory): number =>
    findings.filter((finding) => finding.category === category).length;
  const important = findings.filter(
    (finding) => finding.severity === 'Critical' || finding.severity === 'High',
  ).length;

  return (
    <main className="results-page">
      <header className="results-header">
        <div>
          <span className="eyebrow">읽기 전용 · 내 컴퓨터에서 처리</span>
          <h1>SearchDev 검사 결과</h1>
          <p className="mono">{state?.targetUrl ?? '검사 결과를 불러오는 중…'}</p>
        </div>
        <div className="results-actions">
          <span className={`status ${state?.phase ?? 'Stopped'}`}>
            {state ? phaseKo[state.phase] : '검사 대기'}
          </span>
          <select
            aria-label="보고서 저장"
            defaultValue=""
            disabled={!state}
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
            <option value="html">읽기 쉬운 HTML</option>
            <option value="md">마크다운</option>
            <option value="json">JSON</option>
            <option value="sarif">SARIF</option>
          </select>
        </div>
      </header>

      {error && <p className="result-error">{error}</p>}
      <section className="result-summary">
        <article className="result-score card">
          <span>사이트 건강 점수</span>
          <strong>{health.score ?? '—'}</strong>
          <p>{health.label} · 공식 보안 인증이나 절대 평가가 아닌 우선순위 참고 점수입니다.</p>
          <div className="deduction-list">
            {Object.entries(health.deductionsByCategory).map(([category, value]) => (
              <span key={category}>
                {categoryKo[category as FindingCategory]} -{value}
              </span>
            ))}
          </div>
          {health.topFactors.length > 0 && (
            <div className="score-causes">
              <h3>점수를 가장 많이 낮춘 항목</h3>
              <ul>
                {health.topFactors.map((factor) => (
                  <li key={factor.ruleId}>
                    <span>{ruleLabelKo(factor.ruleId, factor.category)}</span>
                    <small>{factor.count.toLocaleString()}곳</small>
                    <b>-{factor.deduction}</b>
                  </li>
                ))}
              </ul>
              <small>
                같은 문제가 여러 번 나와도 감점은 완만하게 늘어나고, 안내 수준 항목은 감점하지
                않습니다. 위 항목부터 해결하면 점수가 가장 크게 올라갑니다.
              </small>
            </div>
          )}
        </article>
        <div className="result-stats">
          <article className="card">
            <strong>{important}</strong>
            <span>중요 문제</span>
          </article>
          <article className="card">
            <strong>{count('Errors')}</strong>
            <span>오류</span>
          </article>
          <article className="card">
            <strong>{count('Performance')}</strong>
            <span>성능 문제</span>
          </article>
          <article className="card">
            <strong>{count('Accessibility')}</strong>
            <span>접근성 문제</span>
          </article>
          <article className="card">
            <strong>{count('Security')}</strong>
            <span>보안 설정 문제</span>
          </article>
        </div>
      </section>

      <section className="category-summary card">
        <h2>분야별 요약</h2>
        <div>
          {categories.map((category) => (
            <span key={category}>
              <b>{count(category)}</b>
              {categoryKo[category]}
            </span>
          ))}
        </div>
      </section>

      <section className="plain-findings">
        <header>
          <h2>우선 확인할 문제</h2>
          <p>각 항목을 열면 개발자에게 그대로 전달할 요청 내용을 확인할 수 있습니다.</p>
        </header>
        {ordered.map((raw) => {
          const finding = localizeFinding(raw);
          return (
            <details className="plain-finding card" key={finding.id}>
              <summary>
                <span className={`pill sev-${finding.severity}`}>
                  {severityKo[finding.severity]}
                </span>
                <strong>{finding.title}</strong>
                <span className="pill">{confidenceKo[finding.confidence]}</span>
                <span>
                  {categoryKo[finding.category]} ·{' '}
                  {baseline.has(finding.fingerprint) ? '기존 문제' : '새 문제'}
                </span>
              </summary>
              <div className="finding-explanation">
                <section>
                  <h3>무엇이 문제인가요?</h3>
                  <p>{finding.description}</p>
                </section>
                <section>
                  <h3>왜 확인해야 하나요?</h3>
                  <p>{finding.whyItMatters}</p>
                </section>
                <section>
                  <h3>현재 위험 정도</h3>
                  <p>
                    {severityKo[finding.severity]} — {severityExplanation[finding.severity]}
                  </p>
                </section>
                <section>
                  <h3>개발자에게 요청할 내용</h3>
                  <p>{finding.recommendation}</p>
                </section>
                <section>
                  <h3>확인 근거</h3>
                  <p>{finding.evidence.summary}</p>
                  <small>
                    {confidenceKo[finding.confidence]} 근거이며 취약점으로 과장하지 않습니다.
                  </small>
                </section>
              </div>
            </details>
          );
        })}
        {!ordered.length && (
          <p className="empty card">
            표시할 문제가 없습니다. 검사 결과가 사이트의 전체 보안이나 품질을 보장하지는 않습니다.
          </p>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Results />);
