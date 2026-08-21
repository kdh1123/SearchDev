/**
 * 화면 표시 환경설정.
 *
 * 검사 규칙 설정(`RuleSettings`)과 의도적으로 분리되어 있습니다. 규칙 설정은 "무엇을 검사할지"를,
 * 이 환경설정은 "결과를 어떻게 보여 줄지"를 결정합니다. 저장 위치도 다르며(`uiPreferences`),
 * 확장 프로그램 화면에서만 읽고 쓰기 때문에 새로운 런타임 메시지가 필요하지 않습니다.
 */

export type ViewMode = 'simple' | 'developer';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface FilterPreset {
  id: string;
  name: string;
  query: string;
  severity: string;
  confidence: string;
  category: string;
  status: string;
  baseline: string;
}

export interface UiPreferences {
  /** 쉬운 보기 / 개발자 보기 */
  viewMode: ViewMode;
  theme: ThemePreference;
  /** 첫 사용 안내를 이미 끝냈는지 */
  onboardingDone: boolean;
  /** 기준선으로 숨겨진 항목도 함께 볼지 */
  showBaselineHidden: boolean;
  /** 발견 사항 묶어 보기 방식 */
  findingGrouping: 'none' | 'rule' | 'url';
  filterPresets: FilterPreset[];
}

export const defaultUiPreferences: UiPreferences = {
  viewMode: 'simple',
  theme: 'system',
  onboardingDone: false,
  showBaselineHidden: false,
  findingGrouping: 'none',
  filterPresets: [],
};

const storageKey = 'uiPreferences';
const maxPresets = 20;

function normalizePreset(value: unknown, index: number): FilterPreset | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const text = (key: string, fallback: string): string =>
    typeof item[key] === 'string' ? (item[key] as string).slice(0, 200) : fallback;
  const name = text('name', '');
  if (!name) return null;
  return {
    id: text('id', `preset-${index}`),
    name,
    query: text('query', ''),
    severity: text('severity', 'All'),
    confidence: text('confidence', 'All'),
    category: text('category', 'All'),
    status: text('status', 'All'),
    baseline: text('baseline', 'All'),
  };
}

export function normalizeUiPreferences(value?: Partial<UiPreferences> | unknown): UiPreferences {
  if (!value || typeof value !== 'object') return defaultUiPreferences;
  const raw = value as Record<string, unknown>;
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T =>
    allowed.includes(raw[key] as T) ? (raw[key] as T) : fallback;
  return {
    viewMode: pick('viewMode', ['simple', 'developer'] as const, defaultUiPreferences.viewMode),
    theme: pick('theme', ['system', 'light', 'dark'] as const, defaultUiPreferences.theme),
    onboardingDone: raw.onboardingDone === true,
    showBaselineHidden: raw.showBaselineHidden === true,
    findingGrouping: pick(
      'findingGrouping',
      ['none', 'rule', 'url'] as const,
      defaultUiPreferences.findingGrouping,
    ),
    filterPresets: Array.isArray(raw.filterPresets)
      ? raw.filterPresets
          .slice(0, maxPresets)
          .map(normalizePreset)
          .filter((preset): preset is FilterPreset => preset !== null)
      : [],
  };
}

export async function loadUiPreferences(): Promise<UiPreferences> {
  try {
    const stored = await chrome.storage.local.get(storageKey);
    return normalizeUiPreferences(stored[storageKey]);
  } catch {
    return defaultUiPreferences;
  }
}

export async function saveUiPreferences(preferences: UiPreferences): Promise<void> {
  // 표시 설정 저장이 실패해도 검사 자체는 계속 사용할 수 있어야 합니다.
  try {
    await chrome.storage.local.set({ [storageKey]: normalizeUiPreferences(preferences) });
  } catch {
    /* 저장 공간을 쓸 수 없으면 이번 세션 동안만 설정이 유지됩니다. */
  }
}
