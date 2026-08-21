import React, { useId, useState } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';
import { Dialog } from './Dialog';
import type { FilterPreset } from '../preferences';
import type { FindingFilterState } from '../../core/filters';

export const maxFilterPresets = 20;

/** 저장된 프리셋을 필터 상태로 되돌립니다. 알 수 없는 값은 필터 계층에서 다시 걸러집니다. */
export function presetToFilters(preset: FilterPreset): FindingFilterState {
  return {
    query: preset.query,
    severity: preset.severity as FindingFilterState['severity'],
    confidence: preset.confidence as FindingFilterState['confidence'],
    category: preset.category as FindingFilterState['category'],
    status: preset.status as FindingFilterState['status'],
    baseline: preset.baseline as FindingFilterState['baseline'],
  };
}

export function filtersToPreset(name: string, filters: FindingFilterState): FilterPreset {
  return {
    id: crypto.randomUUID(),
    name: name.trim().slice(0, 60),
    query: filters.query.trim(),
    severity: filters.severity,
    confidence: filters.confidence,
    category: filters.category,
    status: filters.status,
    baseline: filters.baseline,
  };
}

export function isSamePreset(preset: FilterPreset, filters: FindingFilterState): boolean {
  const current = filtersToPreset(preset.name, filters);
  return (
    current.query === preset.query &&
    current.severity === preset.severity &&
    current.confidence === preset.confidence &&
    current.category === preset.category &&
    current.status === preset.status &&
    current.baseline === preset.baseline
  );
}

export interface FilterPresetBarProps {
  presets: FilterPreset[];
  filters: FindingFilterState;
  /** 지금 필터로 저장할 만한 조건이 있는지 */
  canSave: boolean;
  onApply: (preset: FilterPreset) => void;
  onChange: (presets: FilterPreset[]) => void;
  onNotify: (tone: 'success' | 'info' | 'error', message: string) => void;
}

/**
 * 자주 쓰는 필터 조합을 이름 붙여 저장하고 한 번에 다시 적용합니다.
 * 저장 위치는 화면 표시 환경설정이며, 검사 규칙 설정과 섞이지 않습니다.
 */
export function FilterPresetBar({
  presets,
  filters,
  canSave,
  onApply,
  onChange,
  onNotify,
}: FilterPresetBarProps): React.JSX.Element {
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const nameId = useId();
  const full = presets.length >= maxFilterPresets;
  const duplicate = presets.some((preset) => preset.name === name.trim());

  const save = (): void => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const preset = filtersToPreset(trimmed, filters);
    // 같은 이름이 있으면 덮어써서 목록이 중복으로 늘어나지 않게 합니다.
    const next = duplicate
      ? presets.map((item) => (item.name === trimmed ? { ...preset, id: item.id } : item))
      : [...presets, preset];
    onChange(next.slice(0, maxFilterPresets));
    onNotify('success', `필터 프리셋 “${trimmed}”을(를) 저장했습니다.`);
    setSaving(false);
    setName('');
  };

  const remove = (preset: FilterPreset): void => {
    onChange(presets.filter((item) => item.id !== preset.id));
    onNotify('info', `“${preset.name}” 프리셋을 삭제했습니다.`);
  };

  return (
    <div className="preset-bar">
      <span className="preset-bar-label muted">
        <Icon name="filter" size={13} /> 필터 프리셋
      </span>
      {presets.length ? (
        <ul>
          {presets.map((preset) => {
            const active = isSamePreset(preset, filters);
            return (
              <li key={preset.id}>
                <button
                  type="button"
                  className={`preset-chip ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => onApply(preset)}
                >
                  {preset.name}
                </button>
                <button
                  type="button"
                  className="preset-remove"
                  aria-label={`${preset.name} 프리셋 삭제`}
                  onClick={() => remove(preset)}
                >
                  <Icon name="close" size={11} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="muted preset-empty">
          자주 쓰는 필터 조합을 저장해 두면 한 번에 다시 적용할 수 있습니다.
        </span>
      )}
      <Button
        size="sm"
        disabled={!canSave || full}
        disabledReason={
          full
            ? `프리셋은 최대 ${maxFilterPresets}개까지 저장할 수 있습니다.`
            : '저장할 필터 조건이 없습니다. 먼저 검색어나 필터를 선택하세요.'
        }
        onClick={() => {
          setName('');
          setSaving(true);
        }}
      >
        현재 필터 저장
      </Button>

      <Dialog
        open={saving}
        title="현재 필터를 프리셋으로 저장"
        confirmLabel={duplicate ? '덮어쓰기' : '저장'}
        onClose={() => setSaving(false)}
        onConfirm={save}
      >
        <p>
          지금 적용된 검색어와 필터를 이름 붙여 저장합니다. 검사 결과가 아니라 “어떻게 걸러 볼지”만
          저장되며, 이 브라우저에만 남습니다.
        </p>
        <label className="preset-name-field" htmlFor={nameId}>
          프리셋 이름
          <input
            id={nameId}
            type="text"
            value={name}
            maxLength={60}
            placeholder="예: 지금 고칠 중요 문제"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && name.trim()) {
                event.preventDefault();
                save();
              }
            }}
          />
        </label>
        {duplicate && (
          <p className="preset-warning">
            같은 이름의 프리셋이 이미 있습니다. 저장하면 기존 내용을 덮어씁니다.
          </p>
        )}
      </Dialog>
    </div>
  );
}
