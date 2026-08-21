import React from 'react';
import type { ScanState } from '../../types/finding';
import {
  describeThresholds,
  formatVital,
  rateVital,
  vitalDefinitions,
  vitalOrder,
  vitalRatingKo,
  type VitalKey,
} from '../../core/vitals';
import { EmptyState, InfoHint } from '../../ui/components/Controls';
import { Icon } from '../../ui/components/Icon';
import { formatTime } from '../../ui/format';
import type { ViewMode } from '../../ui/preferences';

const ratingTone = {
  good: 'tone-good',
  'needs-improvement': 'tone-warn',
  poor: 'tone-bad',
} as const;

function VitalCard({
  vitalKey,
  value,
  viewMode,
}: {
  vitalKey: VitalKey;
  value: number | undefined;
  viewMode: ViewMode;
}): React.JSX.Element {
  const definition = vitalDefinitions[vitalKey];
  const rating = rateVital(vitalKey, value);
  return (
    <article className={`vital card ${rating ? `vital-${rating}` : 'vital-unknown'}`}>
      <header>
        <h3>
          {definition.name}
          <InfoHint text={`${definition.plain} 기준: ${describeThresholds(vitalKey)}`} />
        </h3>
        {viewMode === 'developer' && <code className="mono muted">{definition.short}</code>}
      </header>
      <strong className={`numeric ${rating ? ratingTone[rating] : 'muted'}`}>
        {formatVital(vitalKey, value)}
      </strong>
      {rating ? (
        <p className={ratingTone[rating]}>
          <Icon name={rating === 'good' ? 'check' : rating === 'poor' ? 'error' : 'warning'} />
          {vitalRatingKo[rating]}
        </p>
      ) : (
        <p className="muted">{definition.missingReason}</p>
      )}
      {viewMode === 'developer' && <small className="muted">{describeThresholds(vitalKey)}</small>}
    </article>
  );
}

export function PerformanceView({
  state,
  viewMode,
}: {
  state?: ScanState;
  viewMode: ViewMode;
}): React.JSX.Element {
  const navigation = state?.metrics.navigation;
  const history = (state?.metrics.webVitalsHistory ?? []).slice(-40);
  if (!state)
    return (
      <EmptyState
        icon="play"
        title="검사를 실행하면 속도와 반응성을 측정합니다"
        description="브라우저가 제공하는 측정값만 사용하며, 페이지에 별도의 코드를 넣지 않습니다."
      />
    );

  const measured = vitalOrder.filter((key) => navigation?.[key] !== undefined);
  const maxLcp = Math.max(1, ...history.map((item) => item.lcp ?? 0));

  return (
    <div className="performance">
      <p className="section-note muted">
        판정 기준은 web.dev가 공개한 Core Web Vitals 기준을 그대로 사용합니다. 실제 사용자 환경이
        아닌 지금 이 브라우저에서 관찰한 값이므로 참고용입니다.
      </p>
      <div className="vitals-grid">
        {vitalOrder.map((key) => (
          <VitalCard key={key} vitalKey={key} value={navigation?.[key]} viewMode={viewMode} />
        ))}
      </div>

      {measured.length === 0 && (
        <EmptyState
          icon="info"
          title="아직 측정된 값이 없습니다"
          description="개발자 도구를 연 상태에서 “새로고침 후 검사”를 실행하면 첫 이동부터 측정합니다. 페이지를 몇 번 클릭하면 조작 반응 시간(INP)도 기록됩니다."
        />
      )}

      <section className="card vitals-timeline">
        <header>
          <h2>사용 중 변화 기록</h2>
          <p className="muted">
            검사 시작 후 화면이 보이는 동안 2초마다 기록합니다. 최대 10분까지 기록한 뒤 자동으로
            멈춥니다.
          </p>
        </header>
        {history.length ? (
          <ol className="timeline-list">
            {history.map((item) => {
              const rating = rateVital('lcp', item.lcp);
              return (
                <li key={`${item.observedAt}:${item.final}`}>
                  <time dateTime={new Date(item.observedAt).toISOString()}>
                    {formatTime(item.observedAt)}
                  </time>
                  <span className="timeline-bar" aria-hidden="true">
                    <i
                      className={rating ? `bar-${rating}` : undefined}
                      style={{ width: `${Math.max(2, ((item.lcp ?? 0) / maxLcp) * 100)}%` }}
                    />
                  </span>
                  <span className="numeric">
                    LCP {item.lcp ? `${Math.round(item.lcp)}ms` : '—'}
                  </span>
                  <span className="numeric">CLS {item.cls?.toFixed(3) ?? '—'}</span>
                  <span className="numeric">
                    INP {item.inp ? `${Math.round(item.inp)}ms` : '—'}
                  </span>
                  <b>{item.final ? '최종' : item.visibility === 'visible' ? '표시 중' : '숨김'}</b>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="empty muted">아직 시간별 측정값이 없습니다.</p>
        )}
      </section>

      <p className="section-note muted">
        속도 측정값은 “발견 사항” 목록의 성능 항목과 다릅니다. 여기 있는 값은 브라우저가 잰
        시간이고, 발견 사항은 느린 요청이나 큰 파일처럼 원인이 될 수 있는 항목입니다.
      </p>
    </div>
  );
}
