import React, { useMemo, useState } from 'react';
import type { Finding } from '../../types/finding';
import type { ScanHistoryEntry } from '../../background/historyStore';
import { historyLimits } from '../../background/historyStore';
import { compareWithScan, scoreTrend } from '../../core/history';
import { severityKo, ruleLabelKo } from '../../ui/korean';
import { formatCount, formatDateTime, formatDuration } from '../../ui/format';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { Dialog } from '../../ui/components/Dialog';
import { EmptyState, InfoHint } from '../../ui/components/Controls';

export interface HistoryViewProps {
  origin: string;
  history: ScanHistoryEntry[];
  loading: boolean;
  findings: Finding[];
  hasCurrentScan: boolean;
  onSelect: (finding: Finding) => void;
  onDelete: (origin?: string) => Promise<void>;
  onRefresh: () => void;
}

const retentionDays = Math.round(historyLimits.maxAgeMs / (24 * 60 * 60 * 1_000));

function TrendChart({ history }: { history: ScanHistoryEntry[] }): React.JSX.Element | null {
  const points = scoreTrend(history);
  if (points.length < 2) return null;
  const width = 100;
  const values = points.map((point) => point.score ?? 0);
  const step = width / Math.max(1, points.length - 1);
  const path = values
    .map((value, index) => `${index === 0 ? 'M' : 'L'} ${(index * step).toFixed(2)} ${100 - value}`)
    .join(' ');
  const latest = points.at(-1)?.score;
  const first = points[0]?.score;
  const delta =
    latest !== null && latest !== undefined && first !== null && first !== undefined
      ? latest - first
      : null;
  return (
    <div className="history-trend">
      <h3>
        점수 변화
        <InfoHint text="최근 검사들의 사이트 건강 점수입니다. 위로 갈수록 점수가 높습니다." />
      </h3>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="img"
        aria-label="점수 변화 그래프"
      >
        <line x1="0" y1="10" x2="100" y2="10" className="trend-grid" />
        <line x1="0" y1="50" x2="100" y2="50" className="trend-grid" />
        <line x1="0" y1="90" x2="100" y2="90" className="trend-grid" />
        <path d={path} className="trend-line" vectorEffect="non-scaling-stroke" />
        {values.map((value, index) => (
          // preserveAspectRatio="none"로 가로가 늘어나므로 원 대신 세로 눈금을 씁니다.
          <line
            key={points[index].startedAt}
            x1={index * step}
            x2={index * step}
            y1={100 - value - 4}
            y2={100 - value + 4}
            className="trend-point"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <p className="muted">
        {points.length}회 검사 · 처음 {first ?? '—'}점 → 최근 {latest ?? '—'}점
        {delta !== null && delta !== 0 && (
          <strong className={delta > 0 ? 'tone-good' : 'tone-bad'}>
            {' '}
            {delta > 0 ? `▲ ${delta}점 개선` : `▼ ${Math.abs(delta)}점 하락`}
          </strong>
        )}
      </p>
    </div>
  );
}

export function HistoryView({
  origin,
  history,
  loading,
  findings,
  hasCurrentScan,
  onSelect,
  onDelete,
  onRefresh,
}: HistoryViewProps): React.JSX.Element {
  const [selectedId, setSelectedId] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<'origin' | 'all' | null>(null);
  const selected = useMemo(
    () => history.find((entry) => entry.id === selectedId) ?? history[0],
    [history, selectedId],
  );
  const comparison = useMemo(
    () => compareWithScan(findings, selected, history),
    [findings, selected, history],
  );
  const recurringRules = useMemo(
    () => [...new Set(comparison.recurring.map((finding) => finding.ruleId))],
    [comparison.recurring],
  );

  if (loading) return <p className="muted">검사 기록을 불러오는 중입니다…</p>;

  if (!history.length)
    return (
      <EmptyState
        icon="info"
        title="아직 저장된 검사 기록이 없습니다"
        description={`검사를 마칠 때마다 요약(점수, 건수, 발견 사항 지문)만 이 브라우저에 저장됩니다. 사이트당 최근 ${historyLimits.perOrigin}회, 최대 ${retentionDays}일까지 보관하며 언제든 삭제할 수 있습니다. 발견 사항 본문, 근거, 통신 내용, 헤더는 저장하지 않습니다.`}
      />
    );

  return (
    <div className="history-view">
      <section className="card history-summary">
        <header>
          <div>
            <h2>{origin || '이 사이트'} 검사 기록</h2>
            <p className="muted">
              요약만 이 브라우저에 저장합니다. 사이트당 최근 {historyLimits.perOrigin}회 · 최대{' '}
              {retentionDays}일 보관 · 외부로 전송하지 않습니다.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onRefresh}>
            <Icon name="refresh" size={13} /> 새로 고침
          </Button>
        </header>
        <TrendChart history={history} />
      </section>

      {hasCurrentScan && (
        <section className="card history-compare">
          <h2>
            지금 결과와 비교
            <InfoHint text="선택한 과거 검사와 지금 결과를 맞춰 봅니다. 완전히 같으면 그대로, 화면 구조만 바뀌었으면 위치가 바뀐 문제, 같은 화면에 같은 규칙이 아예 없어졌으면 사라진 문제로 셉니다." />
          </h2>
          <label className="history-compare-select">
            비교 대상
            <select
              value={selected?.id ?? ''}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {history.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {formatDateTime(entry.startedAt)} · {entry.score ?? '—'}점 · {entry.totalFindings}
                  건
                </option>
              ))}
            </select>
          </label>
          <div className="history-delta">
            <article className="delta-new">
              <strong className="numeric">{formatCount(comparison.added.length)}</strong>
              <span>새로 생긴 문제</span>
            </article>
            <article className="delta-resolved">
              <strong className="numeric">{formatCount(comparison.resolved.length)}</strong>
              <span>사라진 문제</span>
            </article>
            <article className="delta-same">
              <strong className="numeric">{formatCount(comparison.unchanged.length)}</strong>
              <span>그대로인 문제</span>
            </article>
            <article className="delta-moved">
              <strong className="numeric">{formatCount(comparison.moved.length)}</strong>
              <span>
                위치가 바뀐 문제
                <InfoHint text="같은 화면의 같은 문제인데 요소 위치나 근거 문구만 달라진 항목입니다. 화면을 고쳐서 사라진 것이 아니므로 새 문제로도, 해결된 문제로도 세지 않습니다." />
              </span>
            </article>
            <article className="delta-recurring">
              <strong className="numeric">{formatCount(comparison.recurring.length)}</strong>
              <span>
                다시 나타난 문제
                <InfoHint text="과거 검사에서 한 번 사라졌다가 지금 다시 발견된 문제입니다. 원인이 완전히 해결되지 않았을 가능성이 높습니다." />
              </span>
            </article>
          </div>
          {comparison.recurring.length > 0 && (
            <div className="history-recurring">
              <h3>
                <Icon name="warning" /> 고쳤다가 되돌아온 문제
              </h3>
              <p className="muted">
                과거 검사에서 한 번 사라졌다가 지금 다시 발견된 항목입니다. 원인이 완전히 해결되지
                않았을 수 있으니 우선 확인하세요.
              </p>
              <ul>
                {comparison.recurring.slice(0, 8).map((finding) => (
                  <li key={finding.id}>
                    <button type="button" onClick={() => onSelect(finding)}>
                      <span className={`pill pill-sev-${finding.severity}`}>
                        {severityKo[finding.severity]}
                      </span>
                      <span className="truncate">
                        {ruleLabelKo(finding.ruleId, finding.category)}
                      </span>
                      <small className="muted truncate">{finding.url}</small>
                    </button>
                  </li>
                ))}
              </ul>
              {recurringRules.length > 1 && (
                <p className="muted">규칙 {recurringRules.length}종에서 재발이 확인되었습니다.</p>
              )}
            </div>
          )}
          {comparison.added.length > 0 && (
            <details className="history-added">
              <summary>새로 생긴 문제 {comparison.added.length}건 보기</summary>
              <ul>
                {comparison.added.slice(0, 20).map((finding) => (
                  <li key={finding.id}>
                    <button type="button" onClick={() => onSelect(finding)}>
                      <span className={`pill pill-sev-${finding.severity}`}>
                        {severityKo[finding.severity]}
                      </span>
                      <span className="truncate">
                        {ruleLabelKo(finding.ruleId, finding.category)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <section className="card history-list-card">
        <h2>보관된 검사</h2>
        <ol className="history-list">
          {history.map((entry) => (
            <li key={entry.id} className={entry.id === selected?.id ? 'is-selected' : ''}>
              <button type="button" onClick={() => setSelectedId(entry.id)}>
                <span className="history-score numeric">{entry.score ?? '—'}</span>
                <span className="history-main">
                  <strong>{formatDateTime(entry.startedAt)}</strong>
                  <small className="muted">
                    {entry.label} · 발견 {formatCount(entry.totalFindings)}건 · 화면{' '}
                    {formatCount(entry.pagesScanned)}개 · 요청 {formatCount(entry.httpRequests)}건 ·{' '}
                    {formatDuration(entry.durationMs)}
                  </small>
                </span>
                <span className="history-severities">
                  {(['Critical', 'High', 'Medium'] as const).map((severity) =>
                    entry.severityCounts[severity] ? (
                      <span key={severity} className={`pill pill-sev-${severity}`}>
                        {severityKo[severity]} {entry.severityCounts[severity]}
                      </span>
                    ) : null,
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section className="card settings-card">
        <h2>기록 삭제</h2>
        <p className="muted">
          삭제한 기록은 되돌릴 수 없습니다. 확장 프로그램을 삭제하면 기록도 함께 사라집니다.
        </p>
        <div className="settings-actions">
          <Button onClick={() => setConfirmDelete('origin')} disabled={!origin}>
            이 사이트 기록 삭제
          </Button>
          <Button variant="danger" onClick={() => setConfirmDelete('all')}>
            모든 사이트 기록 삭제
          </Button>
        </div>
      </section>

      <Dialog
        open={confirmDelete !== null}
        title={
          confirmDelete === 'all' ? '모든 검사 기록을 삭제할까요?' : '이 사이트 기록을 삭제할까요?'
        }
        confirmLabel="삭제"
        tone="danger"
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => {
          void onDelete(confirmDelete === 'all' ? undefined : origin);
          setConfirmDelete(null);
        }}
      >
        <p>
          {confirmDelete === 'all'
            ? `이 브라우저에 저장된 모든 사이트의 검사 요약 ${formatCount(history.length)}건 이상이 삭제됩니다.`
            : `${origin}의 검사 요약 ${formatCount(history.length)}건이 삭제됩니다.`}{' '}
          되돌릴 수 없으며, 이후 비교 기능은 새로 검사한 시점부터 다시 시작됩니다.
        </p>
      </Dialog>
    </div>
  );
}
