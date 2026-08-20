import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RuleSettings, ScanPreset, ScanState } from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import { originPattern } from '../messaging/validation';
import { calculateHealth } from '../core/health';
import { applyScanPreset, defaultRuleSettings, visibleFindings } from '../core/settings';
import { phaseKo } from '../ui/korean';
import '../ui/base.css';
import './popup.css';

function Popup(): React.JSX.Element {
  const [context, setContext] = useState<TabContext>();
  const [state, setState] = useState<ScanState>();
  const [settings, setSettings] = useState<RuleSettings>(defaultRuleSettings);
  const [message, setMessage] = useState('');
  const refresh = useCallback(async (): Promise<void> => {
    const response = (await chrome.runtime.sendMessage({
      type: 'GET_TAB_CONTEXT',
    })) as RuntimeResponse;
    if (response.ok && response.context) {
      setContext(response.context);
      if (response.context.tabId !== undefined) {
        const [current, savedSettings] = (await Promise.all([
          chrome.runtime.sendMessage({ type: 'GET_STATE', tabId: response.context.tabId }),
          chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }),
        ])) as [RuntimeResponse, RuntimeResponse];
        if (current.ok) setState(current.state);
        if (savedSettings.ok && savedSettings.settings) setSettings(savedSettings.settings);
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const running = state?.phase === 'Analyzing' || state?.phase === 'Reloading';
  useEffect(() => {
    // 검사 중일 때만 짧은 간격으로 진행 상황을 갱신합니다.
    if (!running) return;
    const timer = window.setInterval(() => void refresh(), 1_000);
    return () => window.clearInterval(timer);
  }, [running, refresh]);
  const allow = async (): Promise<void> => {
    if (!context) return;
    const pattern = originPattern(context.url);
    if (!pattern) return;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    setMessage(granted ? '현재 사이트 접근을 허용했습니다.' : '사이트 접근이 허용되지 않았습니다.');
    await refresh();
  };
  const scan = async (): Promise<void> => {
    if (context?.tabId === undefined) return;
    const response = (await chrome.runtime.sendMessage({
      type: 'START_SCAN',
      tabId: context.tabId,
      url: context.url,
    })) as RuntimeResponse;
    setMessage(
      response.ok
        ? '검사를 시작했습니다. 자세한 결과는 개발자 도구의 SearchDev에서 확인하세요.'
        : response.error,
    );
    await refresh();
  };
  const stop = async (): Promise<void> => {
    if (context?.tabId === undefined) return;
    await chrome.runtime.sendMessage({ type: 'STOP_SCAN', tabId: context.tabId });
    await refresh();
  };
  const changePreset = async (preset: ScanPreset): Promise<void> => {
    const next = applyScanPreset(settings, preset);
    const response = (await chrome.runtime.sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: next,
    })) as RuntimeResponse;
    if (response.ok && response.settings) setSettings(response.settings);
    else if (!response.ok) setMessage(response.error);
  };
  const openResults = async (): Promise<void> => {
    if (context?.tabId === undefined) return;
    await chrome.tabs.create({
      url: chrome.runtime.getURL(`results.html?tabId=${context.tabId}`),
    });
  };
  // 패널·결과 화면과 같은 기준(숨긴 규칙과 기준선 제외)으로 계산해 점수가 화면마다 달라지지 않게 합니다.
  const findings = useMemo(
    () => visibleFindings(state?.findings ?? [], settings),
    [state?.findings, settings],
  );
  const health = calculateHealth(state, findings);
  const important = findings.filter((finding) =>
    ['Critical', 'High'].includes(finding.severity),
  ).length;
  const categoryCount = (category: string): number =>
    findings.filter((finding) => finding.category === category).length;
  return (
    <main className="popup">
      <header>
        <div className="logo">SD</div>
        <div>
          <h1>SearchDev</h1>
          <span className={`status ${state?.phase ?? 'Stopped'}`}>
            {state ? phaseKo[state.phase] : '검사 대기'}
          </span>
        </div>
      </header>
      <section className="site card">
        <strong>{context?.title ?? '현재 탭을 확인하는 중…'}</strong>
        <span className="mono muted">{context?.origin || '검사할 수 없는 Chrome 화면'}</span>
        <span>
          {context?.supported
            ? context.permissionGranted
              ? '사이트 접근 허용됨'
              : '검사하려면 사이트 접근 허용 필요'
            : '이 화면은 검사할 수 없습니다'}
        </span>
      </section>
      <label className="preset-select">
        <span>검사 범위</span>
        <select
          value={settings.scanPreset}
          onChange={(event) => void changePreset(event.target.value as ScanPreset)}
        >
          <option value="quick">빠른 검사</option>
          <option value="standard">표준 검사</option>
          <option value="thorough">정밀 검사</option>
        </select>
      </label>
      <div className="actions">
        {!context?.permissionGranted && (
          <button className="primary" disabled={!context?.supported} onClick={() => void allow()}>
            이 사이트 허용
          </button>
        )}
        <button
          className="primary"
          disabled={!context?.permissionGranted}
          onClick={() => void scan()}
        >
          검사 시작
        </button>
        <button disabled={!state || state.phase === 'Stopped'} onClick={() => void stop()}>
          검사 중지
        </button>
        <button disabled={!state} onClick={() => void openResults()}>
          결과 자세히 보기
        </button>
      </div>
      {state && (
        <section className="popup-results card">
          <div className="popup-score">
            <span>사이트 건강 점수</span>
            <strong>{health.score ?? '—'}</strong>
            <small>{health.label} · 공식 인증 점수가 아닙니다.</small>
          </div>
          <div className="popup-metrics">
            <span>
              <b>{important}</b> 중요 문제
            </span>
            <span>
              <b>{categoryCount('Errors')}</b> 오류
            </span>
            <span>
              <b>{categoryCount('Performance')}</b> 성능
            </span>
            <span>
              <b>{categoryCount('Accessibility')}</b> 접근성
            </span>
            <span>
              <b>{categoryCount('Security')}</b> 보안 설정
            </span>
          </div>
        </section>
      )}
      {message && <p className="notice">{message}</p>}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Popup />);
