import { useCallback, useEffect, useState } from 'react';
import {
  defaultUiPreferences,
  loadUiPreferences,
  saveUiPreferences,
  type UiPreferences,
} from '../preferences';

export interface UiPreferencesApi {
  preferences: UiPreferences;
  update: (patch: Partial<UiPreferences>) => void;
  ready: boolean;
}

/** 표시 환경설정을 읽어 오고, 바뀔 때마다 로컬 저장소에 반영합니다. */
export function useUiPreferences(): UiPreferencesApi {
  const [preferences, setPreferences] = useState<UiPreferences>(defaultUiPreferences);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void loadUiPreferences().then((stored) => {
      if (!active) return;
      setPreferences(stored);
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const update = useCallback((patch: Partial<UiPreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...patch };
      void saveUiPreferences(next);
      return next;
    });
  }, []);

  useApplyTheme(preferences.theme);
  return { preferences, update, ready };
}

/**
 * 테마를 문서 루트에 반영합니다. DevTools 안에서는 DevTools 테마를, 그 밖에서는 운영체제 설정을
 * 따르며, 사용자가 직접 고른 값이 있으면 그 값이 우선합니다.
 */
function useApplyTheme(theme: UiPreferences['theme']): void {
  useEffect(() => {
    const root = document.documentElement;
    if (theme !== 'system') {
      root.dataset.theme = theme;
      return;
    }
    const devtoolsTheme = chrome.devtools?.panels?.themeName;
    if (devtoolsTheme) {
      root.dataset.theme = devtoolsTheme === 'dark' ? 'dark' : 'light';
      return;
    }
    delete root.dataset.theme;
  }, [theme]);
}
