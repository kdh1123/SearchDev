import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RuleSettings, ScanState } from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import { defaultRuleSettings, visibleFindings } from '../core/settings';

export const panelTabId = chrome.devtools?.inspectedWindow?.tabId;

export interface PanelData {
  context?: TabContext;
  state?: ScanState;
  settings: RuleSettings;
  /** 최초 조회가 끝났는지 */
  ready: boolean;
  /** 검사가 진행 중인지 */
  busy: boolean;
  refresh: () => Promise<void>;
  setState: (state: ScanState | undefined) => void;
  setSettings: (settings: RuleSettings) => void;
}

/**
 * 패널이 필요로 하는 세 가지 상태(탭 정보·검사 상태·규칙 설정)를 한곳에서 조회합니다.
 * 검사 중에는 자주, 끝난 뒤에는 드물게 갱신해 불필요한 메시지를 줄입니다.
 */
export function usePanelData(onError: (message: string) => void): PanelData {
  const [context, setContext] = useState<TabContext>();
  const [state, setState] = useState<ScanState>();
  const [settings, setSettings] = useState<RuleSettings>(defaultRuleSettings);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    if (panelTabId === undefined) {
      setReady(true);
      return;
    }
    try {
      const [tabResponse, stateResponse, settingsResponse] = (await Promise.all([
        chrome.runtime.sendMessage({ type: 'GET_TAB_CONTEXT', tabId: panelTabId }),
        chrome.runtime.sendMessage({ type: 'GET_STATE', tabId: panelTabId }),
        chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }),
      ])) as [RuntimeResponse, RuntimeResponse, RuntimeResponse];
      if (tabResponse.ok) setContext(tabResponse.context);
      if (stateResponse.ok) setState(stateResponse.state);
      if (settingsResponse.ok && settingsResponse.settings) setSettings(settingsResponse.settings);
    } catch {
      onError('확장 프로그램과 연결하지 못했습니다. 개발자 도구를 닫았다 다시 열어 주세요.');
    } finally {
      setReady(true);
    }
  }, [onError]);

  const busy =
    state?.phase === 'Analyzing' || state?.phase === 'Reloading' || state?.phase === 'Recording';

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), busy ? 750 : 3_000);
    return () => window.clearInterval(timer);
  }, [refresh, busy]);

  useEffect(() => {
    if (!chrome.devtools?.network?.onNavigated) return;
    const listener = (): void => {
      window.setTimeout(() => void refresh(), 900);
    };
    chrome.devtools.network.onNavigated.addListener(listener);
    return () => chrome.devtools.network.onNavigated.removeListener(listener);
  }, [refresh]);

  return { context, state, settings, ready, busy, refresh, setState, setSettings };
}

/** 숨김 규칙과 기준선을 반영한 목록. 팝업·패널·결과 페이지가 같은 기준을 씁니다. */
export function useVisibleFindings(
  state: ScanState | undefined,
  settings: RuleSettings,
  includeBaselineHidden: boolean,
) {
  const all = useMemo(() => state?.findings ?? [], [state?.findings]);
  const scored = useMemo(() => visibleFindings(all, settings), [all, settings]);
  const suppressed = useMemo(
    () => new Set(settings.suppressedRuleIds),
    [settings.suppressedRuleIds],
  );
  const baseline = useMemo(
    () => new Set(settings.baselineFingerprints),
    [settings.baselineFingerprints],
  );
  const listed = useMemo(
    () =>
      includeBaselineHidden ? all.filter((finding) => !suppressed.has(finding.ruleId)) : scored,
    [includeBaselineHidden, all, suppressed, scored],
  );
  return { all, scored, listed, baseline, suppressed };
}
