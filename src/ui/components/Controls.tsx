import React, { useId } from 'react';
import { Icon } from './Icon';
import { Button } from './Button';

/** 두세 개 중 하나를 고르는 전환 컨트롤. 라디오 그룹 의미를 그대로 유지합니다. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'md',
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; hint?: string }>;
  onChange: (value: T) => void;
  size?: 'md' | 'sm';
}): React.JSX.Element {
  const name = useId();
  return (
    <div
      className={`sd-segmented ${size === 'sm' ? 'sd-segmented-sm' : ''}`}
      role="radiogroup"
      aria-label={label}
    >
      {options.map((option) => {
        const id = `${name}-${option.value}`;
        return (
          <React.Fragment key={option.value}>
            <input
              type="radio"
              id={id}
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <label htmlFor={id} title={option.hint}>
              {option.label}
            </label>
          </React.Fragment>
        );
      })}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  resultCount,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label: string;
  resultCount?: number;
}): React.JSX.Element {
  const id = useId();
  const statusId = `${id}-status`;
  return (
    <div className="sd-search">
      <label className="visually-hidden" htmlFor={id}>
        {label}
      </label>
      <Icon name="search" className="sd-search-icon" />
      <input
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-describedby={resultCount === undefined ? undefined : statusId}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <Button
          variant="ghost"
          size="sm"
          className="btn-icon sd-search-clear"
          aria-label="검색어 지우기"
          onClick={() => onChange('')}
        >
          <Icon name="close" size={13} />
        </Button>
      )}
      {resultCount !== undefined && (
        <span id={statusId} className="visually-hidden" aria-live="polite">
          검색 결과 {resultCount}건
        </span>
      )}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  count?: number;
}

/** 각 선택지에 결과 개수를 함께 보여 주는 필터 드롭다운입니다. */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className="sd-field-inline">
      <label className="visually-hidden" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
            {option.count === undefined ? '' : ` (${option.count})`}
          </option>
        ))}
      </select>
    </div>
  );
}

export interface ActiveFilter {
  id: string;
  label: string;
  clear: () => void;
}

/** 현재 적용된 필터를 눈에 보이게 나열하고 하나씩 또는 한 번에 해제합니다. */
export function FilterChips({
  filters,
  onClearAll,
}: {
  filters: ActiveFilter[];
  onClearAll: () => void;
}): React.JSX.Element | null {
  if (!filters.length) return null;
  return (
    <div className="sd-chips" role="group" aria-label="적용된 필터">
      {filters.map((filter) => (
        <button
          key={filter.id}
          type="button"
          className="sd-chip"
          onClick={filter.clear}
          aria-label={`${filter.label} 필터 해제`}
        >
          <span>{filter.label}</span>
          <Icon name="close" size={12} />
        </button>
      ))}
      <Button variant="ghost" size="sm" onClick={onClearAll}>
        필터 초기화
      </Button>
    </div>
  );
}

export function EmptyState({
  icon = 'info',
  title,
  description,
  action,
}: {
  icon?: React.ComponentProps<typeof Icon>['name'];
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="sd-empty">
      <Icon name={icon} size={22} />
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

/**
 * 도움말 텍스트. 마우스 hover에만 의존하지 않도록 버튼으로 만들어 키보드 초점과 클릭으로도 열립니다.
 */
export function InfoHint({ text }: { text: string }): React.JSX.Element {
  const id = useId();
  const [open, setOpen] = React.useState(false);
  return (
    <span className="sd-hint">
      <button
        type="button"
        className="sd-hint-trigger"
        aria-label="설명 보기"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        <Icon name="info" size={13} />
      </button>
      <span id={id} role="tooltip" className={`sd-hint-body ${open ? 'is-open' : ''}`}>
        {text}
      </span>
    </span>
  );
}
