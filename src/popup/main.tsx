import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RuleSettings, ScanPreset, ScanState } from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import { originPattern } from '../messaging/validation';
import { calculateHealth } from '../core/health';
import { applyScanPreset, defaultRuleSettings, visibleFindings } from '../core/settings';
import { phaseKo, ruleLabelKo, severityKo } from '../ui/korean';
import { Button } from '../ui/components/Button';
import { Icon } from '../ui/components/Icon';
import { EmptyState } from '../ui/components/Controls';
import { NoticeStack, useNotices } from '../ui/components/Notices';
import { useUiPreferences } from '../ui/hooks/useUiPreferences';
import { formatCount, formatDuration } from '../ui/format';
import '../ui/base.css';
import '../ui/components/components.css';
import './popup.css';

const presetCopy: Record<ScanPreset, { label: string; description: string }> = {
  quick: { label: '빠른 검사', description: '핵심만 짧게 (약 1초 내외)' },
  standard: { label: '표준 검사', description: '속도와 범위의 균형' },
  thorough: { label: '정밀 검사', description: '삽입 화면까지 넓게 (더 오래 걸림)' },
};

type Step = 1 | 2 | 3;

function Steps({ current }: { current: Step }): React.JSX.Element {
  const steps: Array<{ id: Step; label: string }> = [
    { id: 1, label: '사이트 허용' },
    { id: 2, label: '검사 실행' },
    { id: 3, label: '결과 확인' },
  ];
  return (
    <ol className="popup-steps" aria-label="사용 순서">
      {steps.map((step) => (
        <li
          key={step.id}
          className={step.id === current ? 'is-current' : step.id < current ? 'is-done' : ''}
          aria-current={step.id === current ? 'step' : undefined}
        >
          <span aria-hidden="true">
            {step.id < current ? <Icon name="check" size={12} /> : step.id}
          </span>
          {step.label}
        </li>
      ))}
    </ol>
  );
}

function Popup(): React.JSX.Element {
  const [context, setContext] = useState<TabContext>();
  const [state, setState] = useState<ScanState>();
  const [settings, setSettings] = useState<RuleSettings>(defaultRuleSettings);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const { notices, push, dismiss } = useNotices(2);
  const { preferences, update } = useUiPreferences();

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'GET_TAB_CONTEXT',
      })) as RuntimeResponse;
      if (!response.ok) {
        push('error', response.error);
        return;
      }
      setContext(response.context);
      if (response.context?.tabId === undefined) return;
      const [current, savedSettings] = (await Promise.all([
        chrome.runtime.sendMessage({ type: 'GET_STATE', tabId: response.context.tabId }),
        chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }),
      ])) as [RuntimeResponse, RuntimeResponse];
      if (current.ok) setState(current.state);
      if (savedSettings.ok && savedSettings.settings) setSettings(savedSettings.settings);
    } catch {
      push('error', '확장 프로그램과 연결하지 못했습니다. 브라우저를 다시 시작해 주세요.');
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const running = state?.phase === 'Analyzing' || state?.phase === 'Reloading';
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void refresh(), 1_000);
    return () => window.clearInterval(timer);
  }, [running, refresh]);

  const findings = useMemo(
    () => visibleFindings(state?.findings ?? [], settings),
    [state?.findings, settings],
  );
  const health = calculateHealth(state, findings);
  const important = findings.filter((finding) =>
    ['Critical', 'High'].includes(finding.severity),
  ).length;

  const step: Step = !context?.permissionGranted ? 1 : state ? 3 : 2;

  const allow = async (): Promise<void> => {
    const pattern = context && originPattern(context.url);
    if (!pattern) return;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    push(
      granted ? 'success' : 'warning',
      granted
        ? '이 사이트를 검사할 수 있습니다. 이제 검사를 시작해 보세요.'
        : '사이트 접근이 허용되지 않아 검사할 수 없습니다.',
    );
    await refresh();
  };

  const scan = async (): Promise<void> => {
    if (context?.tabId === undefined) return;
    setScanning(true);
    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'START_SCAN',
        tabId: context.tabId,
        url: context.url,
      })) as RuntimeResponse;
      push(
        response.ok ? 'success' : 'error',
        response.ok ? '검사를 마쳤습니다. 아래에서 요약을 확인하세요.' : response.error,
      );
      await refresh();
    } finally {
      setScanning(false);
    }
  };

  const stop = async (): Promise<void> => {
    if (context?.tabId === undefined) return;
    await chrome.runtime.sendMessage({ type: 'STOP_SCAN', tabId: context.tabId });
    push('info', '검사를 중지했습니다.');
    await refresh();
  };

  const changePreset = async (preset: ScanPreset): Promise<void> => {
    const response = (await chrome.runtime.sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: applyScanPreset(settings, preset),
    })) as RuntimeResponse;
    if (response.ok && response.settings) setSettings(response.settings);
    else if (!response.ok) push('error', response.error);
  };

  const openResults = async (): Promise<void> => {
    if (context?.tabId === undefined) return;
    await chrome.tabs.create({ url: chrome.runtime.getURL(`results.html?tabId=${context.tabId}`) });
  };

  const scanDisabledReason = !context?.supported
    ? '브라우저 내부 화면은 검사할 수 없습니다.'
    : !context.permissionGranted
      ? '먼저 이 사이트 접근을 허용해 주세요.'
      : undefined;

  return (
    <main className="popup">
      <header className="popup-head">
        <div className="logo" aria-hidden="true">
          SD
        </div>
        <div>
          <h1>SearchDev</h1>
          <span className={`status ${state?.phase ?? 'Stopped'}`}>
            {state ? phaseKo[state.phase] : '검사 대기'}
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="btn-icon"
          aria-label={preferences.viewMode === 'simple' ? '개발자 보기로 전환' : '쉬운 보기로 전환'}
          title={preferences.viewMode === 'simple' ? '개발자 보기로 전환' : '쉬운 보기로 전환'}
          onClick={() =>
            update({ viewMode: preferences.viewMode === 'simple' ? 'developer' : 'simple' })
          }
        >
          <Icon name={preferences.viewMode === 'simple' ? 'shield' : 'target'} />
        </Button>
      </header>

      <Steps current={step} />

      <section className="popup-site card" aria-label="검사 대상">
        <strong className="truncate">
          {context?.title ?? (loading ? '탭 확인 중…' : '알 수 없는 탭')}
        </strong>
        <span className="mono muted truncate" title={context?.origin}>
          {context?.origin || '검사할 수 없는 화면'}
        </span>
        <span className={context?.permissionGranted ? 'success' : 'muted'}>
          {!context?.supported
            ? 'chrome:// 등 브라우저 내부 화면은 검사할 수 없습니다'
            : context.permissionGranted
              ? '이 사이트 검사가 허용되어 있습니다'
              : '검사하려면 사이트 접근 허용이 필요합니다'}
        </span>
      </section>

      <div className="popup-actions">
        {!context?.permissionGranted && (
          <Button
            variant="primary"
            block
            disabled={!context?.supported}
            disabledReason="브라우저 내부 화면은 검사할 수 없습니다."
            onClick={() => void allow()}
          >
            <Icon name="shield" /> 이 사이트 허용
          </Button>
        )}
        <Button
          variant="primary"
          block
          loading={scanning}
          disabled={!context?.permissionGranted || scanning}
          disabledReason={scanDisabledReason}
          onClick={() => void scan()}
        >
          <Icon name="play" /> {scanning ? '검사하는 중…' : '검사 시작'}
        </Button>
        <div className="popup-secondary">
          <Button
            disabled={!state || state.phase === 'Stopped'}
            disabledReason="진행 중인 검사가 없습니다."
            onClick={() => void stop()}
          >
            <Icon name="stop" /> 중지
          </Button>
          <Button
            disabled={!state}
            disabledReason="아직 검사 결과가 없습니다."
            onClick={() => void openResults()}
          >
            <Icon name="external" /> 결과 자세히 보기
          </Button>
        </div>
      </div>

      <fieldset className="popup-presets">
        <legend>검사 범위</legend>
        {(Object.keys(presetCopy) as ScanPreset[]).map((preset) => (
          <label key={preset} className={settings.scanPreset === preset ? 'is-selected' : ''}>
            <input
              type="radio"
              name="preset"
              value={preset}
              checked={settings.scanPreset === preset}
              onChange={() => void changePreset(preset)}
            />
            <span>
              <strong>{presetCopy[preset].label}</strong>
              <small>{presetCopy[preset].description}</small>
            </span>
          </label>
        ))}
      </fieldset>

      {state ? (
        <section className="popup-results card" aria-label="검사 요약">
          <div className="popup-score">
            <span>사이트 건강 점수</span>
            <strong className={health.score === null ? 'muted' : undefined}>
              {health.score ?? '—'}
            </strong>
            <small>{health.label} · 공식 인증 점수가 아닙니다</small>
          </div>
          <div className="popup-metrics">
            <span className={important ? 'is-alert' : undefined}>
              <b>{formatCount(important)}</b> 중요 문제
            </span>
            <span>
              <b>{formatCount(findings.length)}</b> 전체 발견
            </span>
            <span>
              <b>{formatCount(state.metrics.pagesScanned)}</b> 확인한 화면
            </span>
            <span>
              <b>{formatCount(state.metrics.httpRequests)}</b> 통신 요청
            </span>
          </div>
          {health.topFactors.length > 0 && (
            <ul className="popup-causes">
              {health.topFactors.slice(0, 3).map((factor) => (
                <li key={factor.ruleId}>
                  <span className="truncate">{ruleLabelKo(factor.ruleId, factor.category)}</span>
                  <b>-{factor.deduction}</b>
                </li>
              ))}
            </ul>
          )}
          {preferences.viewMode === 'developer' && (
            <dl className="popup-dev">
              <div>
                <dt>검사 시간</dt>
                <dd>
                  {formatDuration(
                    state.metrics.startedAt
                      ? (state.metrics.completedAt ?? Date.now()) - state.metrics.startedAt
                      : undefined,
                  )}
                </dd>
              </div>
              <div>
                <dt>가장 높은 중요도</dt>
                <dd>{findings[0] ? severityKo[findings[0].severity] : '없음'}</dd>
              </div>
            </dl>
          )}
        </section>
      ) : (
        !loading && (
          <EmptyState
            title="아직 검사한 결과가 없습니다"
            description="위의 검사 시작을 누르면 지금 열려 있는 화면을 확인합니다. 통신 기록까지 보려면 F12로 개발자 도구를 열고 SearchDev 탭을 사용하세요."
          />
        )
      )}

      <p className="popup-foot muted">
        읽기 전용 · 내 컴퓨터에서만 처리 · 외부로 전송하지 않습니다
      </p>
      <NoticeStack notices={notices} dismiss={dismiss} />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Popup />);
