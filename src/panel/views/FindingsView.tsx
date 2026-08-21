import React, { useMemo, useRef } from 'react';
import type { Confidence, Finding, FindingCategory, Severity } from '../../types/finding';
import { categories, confidences, findingStatuses, severities } from '../../types/finding';
import {
  facetCounts,
  filterFindings,
  groupFindings,
  isFilterActive,
  sortFindings,
  type FindingFilterState,
  type FindingSort,
} from '../../core/filters';
import { categoryKo, confidenceKo, severityKo } from '../../ui/korean';
import { statusKo } from '../../ui/findingText';
import {
  EmptyState,
  FilterChips,
  FilterSelect,
  SearchField,
  type ActiveFilter,
} from '../../ui/components/Controls';
import { Button } from '../../ui/components/Button';
import { FilterPresetBar, presetToFilters } from '../../ui/components/FilterPresets';
import { Icon } from '../../ui/components/Icon';
import { formatCount } from '../../ui/format';
import { useDebouncedValue } from '../../ui/hooks/useDebouncedValue';
import type { UiPreferences } from '../../ui/preferences';
import { FindingRow } from '../components/FindingRow';

/** 한 번에 그리는 최대 행 수. 결과가 수천 건이어도 목록이 멈추지 않게 합니다. */
const pageSize = 200;

export interface FindingsViewProps {
  findings: Finding[];
  baseline: ReadonlySet<string>;
  filters: FindingFilterState;
  setFilters: (next: FindingFilterState) => void;
  sort: FindingSort;
  setSort: (sort: FindingSort) => void;
  selected?: Finding;
  onSelect: (finding: Finding) => void;
  onVisibleChange: (findings: Finding[]) => void;
  preferences: UiPreferences;
  updatePreferences: (patch: Partial<UiPreferences>) => void;
  searchRef: React.RefObject<HTMLDivElement | null>;
  errorsOnly: boolean;
  suppressedCount: number;
  onOpenSettings: () => void;
  onNotify: (tone: 'success' | 'info' | 'error', message: string) => void;
}

export function FindingsView({
  findings,
  baseline,
  filters,
  setFilters,
  sort,
  setSort,
  selected,
  onSelect,
  onVisibleChange,
  preferences,
  updatePreferences,
  searchRef,
  errorsOnly,
  suppressedCount,
  onOpenSettings,
  onNotify,
}: FindingsViewProps): React.JSX.Element {
  const [limit, setLimit] = React.useState(pageSize);
  const debouncedQuery = useDebouncedValue(filters.query, 200);
  const effective = useMemo(
    () => ({ ...filters, query: debouncedQuery }),
    [filters, debouncedQuery],
  );
  const context = useMemo(() => ({ baseline }), [baseline]);
  const pool = useMemo(
    () => (errorsOnly ? findings.filter((finding) => finding.category === 'Errors') : findings),
    [findings, errorsOnly],
  );

  const filtered = useMemo(
    () => sortFindings(filterFindings(pool, effective, context), sort),
    [pool, effective, context, sort],
  );
  const groups = useMemo(
    () => groupFindings(filtered, preferences.findingGrouping),
    [filtered, preferences.findingGrouping],
  );

  const lastReported = useRef<Finding[]>([]);
  React.useEffect(() => {
    // 상세 패널의 이전/다음 이동이 화면에 보이는 순서를 그대로 따르도록 알려 줍니다.
    if (lastReported.current !== filtered) {
      lastReported.current = filtered;
      onVisibleChange(filtered);
    }
  }, [filtered, onVisibleChange]);

  React.useEffect(() => setLimit(pageSize), [effective, sort, preferences.findingGrouping]);

  const counts = <T extends string>(facet: keyof FindingFilterState, values: readonly T[]) =>
    facetCounts(pool, effective, context, facet as never, values as never) as Map<T, number>;
  const severityCounts = counts('severity', ['All', ...severities] as const);
  const confidenceCounts = counts('confidence', ['All', ...confidences] as const);
  const categoryCounts = counts('category', ['All', ...categories] as const);
  const statusCounts = counts('status', ['All', ...findingStatuses] as const);
  const baselineCounts = counts('baseline', ['All', 'new', 'existing'] as const);

  const set = (patch: Partial<FindingFilterState>): void => setFilters({ ...filters, ...patch });
  const activeChips: ActiveFilter[] = [
    filters.query.trim() && {
      id: 'query',
      label: `검색 "${filters.query.trim()}"`,
      clear: () => set({ query: '' }),
    },
    filters.severity !== 'All' && {
      id: 'severity',
      label: `중요도 ${severityKo[filters.severity as Severity]}`,
      clear: () => set({ severity: 'All' }),
    },
    filters.confidence !== 'All' && {
      id: 'confidence',
      label: `확인 정도 ${confidenceKo[filters.confidence as Confidence]}`,
      clear: () => set({ confidence: 'All' }),
    },
    filters.category !== 'All' && {
      id: 'category',
      label: `분야 ${categoryKo[filters.category as FindingCategory]}`,
      clear: () => set({ category: 'All' }),
    },
    filters.status !== 'All' && {
      id: 'status',
      label: `상태 ${statusKo[filters.status as Finding['status']]}`,
      clear: () => set({ status: 'All' }),
    },
    filters.baseline !== 'All' && {
      id: 'baseline',
      label: filters.baseline === 'new' ? '새 문제만' : '기존 문제만',
      clear: () => set({ baseline: 'All' }),
    },
  ].filter(Boolean) as ActiveFilter[];

  const shown = Math.min(limit, filtered.length);
  // 묶음별로 몇 건까지 그릴지 렌더링 전에 미리 계산합니다.
  const visibleGroups = useMemo(() => {
    const offsets: number[] = [];
    groups.reduce((total, group, index) => {
      offsets[index] = total;
      return total + group.findings.length;
    }, 0);
    return groups
      .map((group, index) => ({
        ...group,
        items: group.findings.slice(0, Math.max(0, limit - offsets[index])),
      }))
      .filter((group) => group.items.length > 0);
  }, [groups, limit]);

  return (
    <div className="list-view">
      <div className="filters" role="search">
        <SearchField
          label="발견 사항 검색"
          placeholder="제목, 설명, 주소, 규칙 ID 검색…"
          value={filters.query}
          resultCount={filtered.length}
          onChange={(query) => set({ query })}
        />
        <FilterSelect
          label="중요도 필터"
          value={filters.severity}
          onChange={(value) => set({ severity: value as Severity | 'All' })}
          options={[
            { value: 'All', label: '모든 중요도', count: severityCounts.get('All') },
            ...severities.map((item) => ({
              value: item,
              label: severityKo[item],
              count: severityCounts.get(item),
            })),
          ]}
        />
        <FilterSelect
          label="확인 정도 필터"
          value={filters.confidence}
          onChange={(value) => set({ confidence: value as Confidence | 'All' })}
          options={[
            { value: 'All', label: '모든 확인 정도', count: confidenceCounts.get('All') },
            ...confidences.map((item) => ({
              value: item,
              label: confidenceKo[item],
              count: confidenceCounts.get(item),
            })),
          ]}
        />
        {!errorsOnly && (
          <FilterSelect
            label="분야 필터"
            value={filters.category}
            onChange={(value) => set({ category: value as FindingCategory | 'All' })}
            options={[
              { value: 'All', label: '모든 분야', count: categoryCounts.get('All') },
              ...categories.map((item) => ({
                value: item,
                label: categoryKo[item],
                count: categoryCounts.get(item),
              })),
            ]}
          />
        )}
        <FilterSelect
          label="처리 상태 필터"
          value={filters.status}
          onChange={(value) => set({ status: value as Finding['status'] | 'All' })}
          options={[
            { value: 'All', label: '모든 상태', count: statusCounts.get('All') },
            ...findingStatuses.map((item) => ({
              value: item,
              label: statusKo[item],
              count: statusCounts.get(item),
            })),
          ]}
        />
        <FilterSelect
          label="기준선 비교 필터"
          value={filters.baseline}
          onChange={(value) => set({ baseline: value as FindingFilterState['baseline'] })}
          options={[
            { value: 'All', label: '새 문제 + 기존 문제', count: baselineCounts.get('All') },
            { value: 'new', label: '새 문제만', count: baselineCounts.get('new') },
            { value: 'existing', label: '기존 문제만', count: baselineCounts.get('existing') },
          ]}
        />
        <FilterSelect
          label="정렬"
          value={sort}
          onChange={(value) => setSort(value as FindingSort)}
          options={[
            { value: 'severity', label: '중요도순' },
            { value: 'newest', label: '최근 발견순' },
            { value: 'occurrences', label: '많이 발생한 순' },
            { value: 'category', label: '분야별' },
          ]}
        />
        <FilterSelect
          label="묶어 보기"
          value={preferences.findingGrouping}
          onChange={(value) =>
            updatePreferences({ findingGrouping: value as UiPreferences['findingGrouping'] })
          }
          options={[
            { value: 'none', label: '묶지 않기' },
            { value: 'rule', label: '규칙별 묶기' },
            { value: 'url', label: '주소별 묶기' },
          ]}
        />
      </div>

      <FilterPresetBar
        presets={preferences.filterPresets}
        filters={filters}
        canSave={isFilterActive(filters)}
        onApply={(preset) => setFilters(presetToFilters(preset))}
        onChange={(filterPresets) => updatePreferences({ filterPresets })}
        onNotify={onNotify}
      />

      <div className="list-status">
        <FilterChips
          filters={activeChips}
          onClearAll={() =>
            setFilters({
              query: '',
              severity: 'All',
              confidence: 'All',
              category: 'All',
              status: 'All',
              baseline: 'All',
            })
          }
        />
        <p className="muted" aria-live="polite">
          {isFilterActive(effective)
            ? `${formatCount(pool.length)}건 중 ${formatCount(filtered.length)}건 표시`
            : `${formatCount(filtered.length)}건`}
          {filtered.length > shown && ` · 우선 ${formatCount(shown)}건만 그림`}
          {suppressedCount > 0 && (
            <>
              {' · '}
              <button type="button" className="link-button" onClick={onOpenSettings}>
                숨긴 규칙 {suppressedCount}개
              </button>
            </>
          )}
        </p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={findings.length ? 'filter' : 'check'}
          title={findings.length ? '조건에 맞는 항목이 없습니다' : '표시할 발견 사항이 없습니다'}
          description={
            findings.length
              ? '필터를 지우면 전체 목록을 다시 볼 수 있습니다.'
              : '검사 결과가 사이트의 전체 보안이나 품질을 보장하지는 않습니다.'
          }
          action={
            findings.length ? (
              <Button
                onClick={() =>
                  setFilters({
                    query: '',
                    severity: 'All',
                    confidence: 'All',
                    category: 'All',
                    status: 'All',
                    baseline: 'All',
                  })
                }
              >
                필터 초기화
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="finding-groups" ref={searchRef}>
          {visibleGroups.map((group) => {
            return (
              <section key={group.key} className="finding-group">
                {preferences.findingGrouping !== 'none' && (
                  <h3 className="finding-group-head">
                    <span className={`pill pill-sev-${group.worstSeverity}`}>
                      {severityKo[group.worstSeverity]}
                    </span>
                    <span className="truncate" title={group.label}>
                      {group.label}
                    </span>
                    <small className="muted numeric">{formatCount(group.findings.length)}건</small>
                  </h3>
                )}
                <ul className="finding-list">
                  {group.items.map((finding) => (
                    <FindingRow
                      key={finding.id}
                      finding={finding}
                      selected={selected?.id === finding.id}
                      viewMode={preferences.viewMode}
                      isNew={!baseline.has(finding.fingerprint)}
                      onSelect={() => onSelect(finding)}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
          {filtered.length > shown && (
            <div className="list-more">
              <Button onClick={() => setLimit((value) => value + pageSize)}>
                <Icon name="chevron-down" /> {formatCount(filtered.length - shown)}건 더 보기
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
