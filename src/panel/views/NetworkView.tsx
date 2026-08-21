import React, { useMemo, useState } from 'react';
import type { NetworkRecord, ScanState } from '../../types/finding';
import {
  formatBytes,
  formatCount,
  formatDuration,
  formatTime,
  resourceKind,
  resourceKinds,
  shortenUrl,
} from '../../ui/format';
import {
  EmptyState,
  FilterChips,
  FilterSelect,
  SearchField,
  type ActiveFilter,
} from '../../ui/components/Controls';
import { Button, IconButton } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { useDebouncedValue } from '../../ui/hooks/useDebouncedValue';
import { useFocusTrap } from '../../ui/hooks/useFocusTrap';
import type { ViewMode } from '../../ui/preferences';

type StatusFilter = 'All' | 'ok' | 'redirect' | 'clientError' | 'serverError' | 'failed';
type CacheFilter = 'All' | 'cache' | 'network';
type SortKey = 'time' | 'duration' | 'size' | 'status';

const rowHeight = 34;
const viewportHeight = 460;

const statusOptions: Array<{ value: StatusFilter; label: string }> = [
  { value: 'All', label: '모든 상태' },
  { value: 'ok', label: '정상 (2xx)' },
  { value: 'redirect', label: '주소 이동 (3xx)' },
  { value: 'clientError', label: '요청 오류 (4xx)' },
  { value: 'serverError', label: '서버 오류 (5xx)' },
  { value: 'failed', label: '응답 없음' },
];

function matchesStatus(record: NetworkRecord, filter: StatusFilter): boolean {
  if (filter === 'All') return true;
  if (filter === 'failed') return record.status === 0;
  if (filter === 'ok') return record.status >= 200 && record.status < 300;
  if (filter === 'redirect') return record.status >= 300 && record.status < 400;
  if (filter === 'clientError') return record.status >= 400 && record.status < 500;
  return record.status >= 500;
}

function statusLabel(record: NetworkRecord): string {
  if (record.status === 0) return '응답 없음';
  return `${record.status}${record.statusText ? ` ${record.statusText}` : ''}`;
}

function statusTone(record: NetworkRecord): string {
  if (record.status === 0 || record.status >= 500) return 'tone-bad';
  if (record.status >= 400) return 'tone-bad';
  if (record.status >= 300) return 'tone-warn';
  return '';
}

export interface NetworkViewProps {
  state?: ScanState;
  viewMode: ViewMode;
  onCopy: (text: string, label: string) => void;
}

export function NetworkView({ state, viewMode, onCopy }: NetworkViewProps): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('All');
  const [method, setMethod] = useState('All');
  const [kind, setKind] = useState('All');
  const [cache, setCache] = useState<CacheFilter>('All');
  const [sort, setSort] = useState<SortKey>('time');
  const [selected, setSelected] = useState<NetworkRecord>();
  const [scrollTop, setScrollTop] = useState(0);
  const debouncedQuery = useDebouncedValue(query, 200);
  const detailRef = useFocusTrap<HTMLDivElement>(Boolean(selected), () => setSelected(undefined));

  const records = useMemo(() => state?.networkRecords ?? [], [state?.networkRecords]);
  const methods = useMemo(
    () => [...new Set(records.map((record) => record.method))].sort(),
    [records],
  );

  const filtered = useMemo(() => {
    const needle = debouncedQuery.trim().toLowerCase();
    const list = records.filter(
      (record) =>
        matchesStatus(record, status) &&
        (method === 'All' || record.method === method) &&
        (kind === 'All' || resourceKind(record.mimeType) === kind) &&
        (cache === 'All' || (cache === 'cache' ? record.fromCache : !record.fromCache)) &&
        (!needle || record.url.toLowerCase().includes(needle)),
    );
    const sorted = [...list];
    if (sort === 'duration') sorted.sort((left, right) => right.duration - left.duration);
    else if (sort === 'size')
      sorted.sort(
        (left, right) =>
          Math.max(right.transferSize, right.resourceSize) -
          Math.max(left.transferSize, left.resourceSize),
      );
    else if (sort === 'status') sorted.sort((left, right) => right.status - left.status);
    else sorted.sort((left, right) => right.startedAt - left.startedAt);
    return sorted;
  }, [records, debouncedQuery, status, method, kind, cache, sort]);

  const chips: ActiveFilter[] = [
    debouncedQuery.trim() && {
      id: 'q',
      label: `주소 "${debouncedQuery.trim()}"`,
      clear: () => setQuery(''),
    },
    status !== 'All' && {
      id: 's',
      label: statusOptions.find((option) => option.value === status)?.label ?? '',
      clear: () => setStatus('All'),
    },
    method !== 'All' && { id: 'm', label: `방식 ${method}`, clear: () => setMethod('All') },
    kind !== 'All' && { id: 'k', label: `종류 ${kind}`, clear: () => setKind('All') },
    cache !== 'All' && {
      id: 'c',
      label: cache === 'cache' ? '캐시에서 가져옴' : '실제 통신함',
      clear: () => setCache('All'),
    },
  ].filter(Boolean) as ActiveFilter[];

  const truncated = (state?.metrics.httpRequests ?? 0) > records.length;
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - 6);
  const end = Math.min(filtered.length, start + Math.ceil(viewportHeight / rowHeight) + 12);
  const redirects = useMemo(
    () =>
      records
        .filter((record) => record.redirectUrl)
        .slice(-20)
        .reverse(),
    [records],
  );

  if (!records.length)
    return (
      <EmptyState
        icon="info"
        title="아직 기록된 통신이 없습니다"
        description="개발자 도구를 연 상태에서 페이지를 이동하거나 도구 모음의 “새로고침 후 검사”를 실행하면 이 화면부터 통신을 기록합니다. 요청·응답 본문과 인증 정보는 수집하지 않습니다."
      />
    );

  return (
    <div className="network-view">
      <div className="filters" role="search">
        <SearchField
          label="통신 주소 검색"
          placeholder="주소 검색…"
          value={query}
          resultCount={filtered.length}
          onChange={setQuery}
        />
        <FilterSelect
          label="응답 상태 필터"
          value={status}
          onChange={(value) => setStatus(value as StatusFilter)}
          options={statusOptions.map((option) => ({
            ...option,
            count: records.filter((record) => matchesStatus(record, option.value)).length,
          }))}
        />
        <FilterSelect
          label="요청 방식 필터"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'All', label: '모든 방식', count: records.length },
            ...methods.map((item) => ({
              value: item,
              label: item,
              count: records.filter((record) => record.method === item).length,
            })),
          ]}
        />
        <FilterSelect
          label="파일 종류 필터"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'All', label: '모든 종류', count: records.length },
            ...resourceKinds
              .map((item) => ({
                value: item,
                label: item,
                count: records.filter((record) => resourceKind(record.mimeType) === item).length,
              }))
              .filter((option) => option.count > 0),
          ]}
        />
        <FilterSelect
          label="캐시 여부 필터"
          value={cache}
          onChange={(value) => setCache(value as CacheFilter)}
          options={[
            { value: 'All', label: '캐시 상관없음', count: records.length },
            {
              value: 'cache',
              label: '캐시에서 가져옴',
              count: records.filter((record) => record.fromCache).length,
            },
            {
              value: 'network',
              label: '실제 통신함',
              count: records.filter((record) => !record.fromCache).length,
            },
          ]}
        />
        <FilterSelect
          label="정렬"
          value={sort}
          onChange={(value) => setSort(value as SortKey)}
          options={[
            { value: 'time', label: '최근순' },
            { value: 'duration', label: '오래 걸린 순' },
            { value: 'size', label: '전송량 많은 순' },
            { value: 'status', label: '상태 코드순' },
          ]}
        />
      </div>

      <div className="list-status">
        <FilterChips
          filters={chips}
          onClearAll={() => {
            setQuery('');
            setStatus('All');
            setMethod('All');
            setKind('All');
            setCache('All');
          }}
        />
        <p className="muted" aria-live="polite">
          {formatCount(records.length)}건 중 {formatCount(filtered.length)}건 표시
          {truncated &&
            ` · 전체 ${formatCount(state?.metrics.httpRequests ?? 0)}건 가운데 최근 기록만 메모리에 남아 있습니다`}
        </p>
      </div>

      {redirects.length > 0 && (
        <details className="redirect-section card">
          <summary>주소 이동 흐름 {redirects.length}건</summary>
          <ul>
            {redirects.map((record) => (
              <li key={record.requestId}>
                <span className="mono truncate" title={record.url}>
                  {shortenUrl(record.url, 60)}
                </span>
                <b className="numeric">→ {record.status}</b>
                <span className="mono truncate" title={record.redirectUrl}>
                  {shortenUrl(record.redirectUrl ?? '', 60)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="network-table card">
        <div className="network-head" role="row">
          <span role="columnheader">방식</span>
          <span role="columnheader">상태</span>
          <span role="columnheader">주소</span>
          <span role="columnheader">종류</span>
          <span role="columnheader">시간</span>
          <span role="columnheader">전송량</span>
        </div>
        {filtered.length ? (
          <div
            className="virtual-network"
            style={{ height: viewportHeight }}
            tabIndex={0}
            role="listbox"
            aria-label="통신 기록"
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            <div className="virtual-network-space" style={{ height: filtered.length * rowHeight }}>
              {filtered.slice(start, end).map((record, offset) => {
                const index = start + offset;
                const size = Math.max(record.transferSize, record.resourceSize);
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected?.requestId === record.requestId}
                    className={`network-row ${
                      selected?.requestId === record.requestId ? 'is-selected' : ''
                    }`}
                    style={{ transform: `translateY(${index * rowHeight}px)` }}
                    key={`${record.requestId}:${index}`}
                    onClick={() => setSelected(record)}
                  >
                    <span>{record.method}</span>
                    <span className={`numeric ${statusTone(record)}`}>
                      {record.status || '실패'}
                    </span>
                    <span className="mono truncate" title={record.url}>
                      {record.url}
                    </span>
                    <span>
                      {resourceKind(record.mimeType)}
                      {record.fromCache && <em className="cache-tag">캐시</em>}
                    </span>
                    <span className="numeric">{formatDuration(record.duration)}</span>
                    <span className="numeric">{size ? formatBytes(size) : '—'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <EmptyState
            icon="filter"
            title="조건에 맞는 통신 기록이 없습니다"
            description="필터를 지우면 전체 기록을 다시 볼 수 있습니다."
          />
        )}
      </div>

      {selected && (
        <aside
          className="drawer network-detail"
          role="dialog"
          aria-modal="false"
          aria-label="통신 상세 정보"
          ref={detailRef}
          tabIndex={-1}
        >
          <header className="drawer-head">
            <div className="drawer-nav">
              <span className="muted">통신 상세</span>
              <IconButton
                label="통신 상세 닫기"
                className="drawer-close"
                onClick={() => setSelected(undefined)}
              >
                <Icon name="close" />
              </IconButton>
            </div>
            <div className="drawer-title">
              <h2 className="mono wrap">{shortenUrl(selected.url, 120)}</h2>
            </div>
          </header>
          <div className="drawer-body">
            <dl className="detail-grid">
              <div>
                <dt>요청 방식</dt>
                <dd>{selected.method}</dd>
              </div>
              <div>
                <dt>응답 상태</dt>
                <dd className={statusTone(selected)}>{statusLabel(selected)}</dd>
              </div>
              <div>
                <dt>파일 종류</dt>
                <dd>
                  {resourceKind(selected.mimeType)}
                  {selected.mimeType && <span className="muted"> · {selected.mimeType}</span>}
                </dd>
              </div>
              <div>
                <dt>걸린 시간</dt>
                <dd>{formatDuration(selected.duration)}</dd>
              </div>
              <div>
                <dt>전송량</dt>
                <dd>
                  {formatBytes(Math.max(selected.transferSize, selected.resourceSize))}
                  {selected.fromCache && <span className="muted"> · 캐시에서 가져옴</span>}
                </dd>
              </div>
              <div>
                <dt>시작 시각</dt>
                <dd>{formatTime(selected.startedAt)}</dd>
              </div>
              {selected.protocol && (
                <div>
                  <dt>프로토콜</dt>
                  <dd className="mono">{selected.protocol}</dd>
                </div>
              )}
              {selected.redirectUrl && (
                <div>
                  <dt>이동한 주소</dt>
                  <dd className="mono wrap">{selected.redirectUrl}</dd>
                </div>
              )}
            </dl>
            <p className="privacy-note">
              <Icon name="shield" /> 요청·응답 본문과 Authorization·Cookie 값은 수집하지 않습니다.
              아래 헤더는 민감한 이름이 이미 가려진 값입니다.
            </p>
            {viewMode === 'developer' && (
              <>
                <details open>
                  <summary>응답 헤더 ({Object.keys(selected.responseHeaders).length})</summary>
                  <dl className="header-list">
                    {Object.entries(selected.responseHeaders).map(([key, value]) => (
                      <div key={key}>
                        <dt className="mono">{key}</dt>
                        <dd className="mono wrap">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
                <details>
                  <summary>요청 헤더 ({Object.keys(selected.requestHeaders).length})</summary>
                  <dl className="header-list">
                    {Object.entries(selected.requestHeaders).map(([key, value]) => (
                      <div key={key}>
                        <dt className="mono">{key}</dt>
                        <dd className="mono wrap">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </>
            )}
          </div>
          <footer className="drawer-foot">
            <Button onClick={() => onCopy(selected.url, '주소')}>
              <Icon name="copy" /> 주소 복사
            </Button>
            <Button
              onClick={() =>
                onCopy(
                  [
                    `url: ${selected.url}`,
                    `method: ${selected.method}`,
                    `status: ${statusLabel(selected)}`,
                    `mimeType: ${selected.mimeType || '(없음)'}`,
                    `protocol: ${selected.protocol ?? '(없음)'}`,
                    `fromCache: ${selected.fromCache}`,
                    `duration: ${Math.round(selected.duration)} ms`,
                    `size: ${Math.max(selected.transferSize, selected.resourceSize)} bytes`,
                    selected.redirectUrl ? `redirect: ${selected.redirectUrl}` : '',
                  ]
                    .filter(Boolean)
                    .join('\n'),
                  '통신 정보',
                )
              }
            >
              <Icon name="copy" /> 상세 정보 복사
            </Button>
          </footer>
        </aside>
      )}
    </div>
  );
}
