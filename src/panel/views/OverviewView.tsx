import React from 'react';
import type { Finding, ScanState } from '../../types/finding';
import type { TabContext } from '../../types/messages';
import type { HealthResult } from '../../core/health';
import { categoryKo, ruleLabelKo, severityKo } from '../../ui/korean';
import { benefitText } from '../../ui/findingText';
import { formatCount, formatDuration } from '../../ui/format';
import { EmptyState, InfoHint } from '../../ui/components/Controls';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import type { ViewMode } from '../../ui/preferences';

export interface OverviewViewProps {
  state?: ScanState;
  context?: TabContext;
  health: HealthResult;
  findings: Finding[];
  baseline: ReadonlySet<string>;
  viewMode: ViewMode;
  presetLabel: string;
  onSelect: (finding: Finding) => void;
  onScan: () => void;
  onAllow: () => void;
  onOpenFindings: () => void;
}

const scoreTone: Record<string, string> = {
  양호: 'tone-good',
  주의: 'tone-warn',
  '개선 필요': 'tone-warn',
  위험: 'tone-bad',
};

export function OverviewView({
  state,
  context,
  health,
  findings,
  baseline,
  viewMode,
  presetLabel,
  onSelect,
  onScan,
  onAllow,
  onOpenFindings,
}: OverviewViewProps): React.JSX.Element {
  // 검사 전·권한 없음처럼 보여 줄 데이터가 없는 상황에서는 숫자 대신 다음 행동을 안내합니다.
  if (context && !context.supported)
    return (
      <EmptyState
        icon="warning"
        title="이 화면은 검사할 수 없습니다"
        description="chrome:// 주소, 확장 프로그램 페이지, 새 탭 화면은 브라우저 정책상 확장 프로그램이 읽을 수 없습니다. 검사할 웹사이트를 연 뒤 다시 시도해 주세요."
      />
    );
  if (context && !context.permissionGranted)
    return (
      <EmptyState
        icon="shield"
        title="먼저 이 사이트 접근을 허용해 주세요"
        description={`${context.origin} 한 곳에만 접근 권한을 요청합니다. 허용해도 페이지를 바꾸지 않고 읽기만 하며, 결과는 내 컴퓨터에만 남습니다.`}
        action={
          <Button variant="primary" onClick={onAllow}>
            <Icon name="shield" /> 이 사이트 허용
          </Button>
        }
      />
    );
  if (!state)
    return (
      <EmptyState
        icon="play"
        title="검사를 실행하면 결과가 여기에 정리됩니다"
        description={`위의 “${presetLabel}”을 누르면 지금 화면의 구조·오류·저장소·스크립트·속도를 확인합니다. 통신 기록까지 모으려면 “새로고침 후 검사”를 사용하세요.`}
        action={
          <Button variant="primary" onClick={onScan}>
            <Icon name="play" /> {presetLabel}
          </Button>
        }
      />
    );

  const priorities = findings
    .filter((finding) => finding.severity !== 'Info' && finding.status !== 'resolved')
    .slice(0, 5);
  const duration = state.metrics.startedAt
    ? (state.metrics.completedAt ?? Date.now()) - state.metrics.startedAt
    : undefined;
  const newCount = findings.filter((finding) => !baseline.has(finding.fingerprint)).length;
  const scanning = state.phase === 'Analyzing' || state.phase === 'Reloading';

  return (
    <div className="overview">
      <section
        className={`score card ${scoreTone[health.label] ?? ''}`}
        aria-label="사이트 건강 점수"
      >
        <header>
          <h2>
            사이트 건강 점수
            <InfoHint text="발견한 문제를 규칙 단위로 묶어 중요도와 근거의 확실성을 곱해 감점한 참고 점수입니다. 공식 보안 인증 점수가 아닙니다." />
          </h2>
          <strong className="numeric">{health.score ?? '—'}</strong>
          <p>
            {health.score === null
              ? '검사가 끝나면 표시됩니다.'
              : `${health.label} · 규칙 ${health.contributingRules}개가 반영되었습니다.`}
          </p>
        </header>
        {health.topFactors.length > 0 && (
          <div className="score-breakdown">
            <h3>점수를 낮춘 항목</h3>
            <ul>
              {health.topFactors.map((factor) => {
                const share = health.deductions
                  ? Math.round((factor.deduction / health.deductions) * 100)
                  : 0;
                return (
                  <li key={factor.ruleId}>
                    <span className="truncate">{ruleLabelKo(factor.ruleId, factor.category)}</span>
                    <span className="score-bar" aria-hidden="true">
                      <i style={{ width: `${Math.max(4, share)}%` }} />
                    </span>
                    <small className="muted numeric">{formatCount(factor.count)}곳</small>
                    <b className="numeric">-{factor.deduction}</b>
                  </li>
                );
              })}
            </ul>
            <p className="muted">
              위 항목부터 해결하면 점수가 가장 크게 오릅니다. 안내 수준 항목은 감점하지 않습니다.
            </p>
          </div>
        )}
      </section>

      <section className="run-summary card" aria-label="실행 요약">
        <h2>이번 검사</h2>
        <dl>
          <div>
            <dt>검사 범위</dt>
            <dd>{presetLabel}</dd>
          </div>
          <div>
            <dt>확인한 화면</dt>
            <dd className="numeric">{formatCount(state.metrics.pagesScanned)}개</dd>
          </div>
          <div>
            <dt>통신 요청</dt>
            <dd className="numeric">{formatCount(state.metrics.httpRequests)}건</dd>
          </div>
          <div>
            <dt>걸린 시간</dt>
            <dd>{formatDuration(duration)}</dd>
          </div>
          <div>
            <dt>새로 생긴 문제</dt>
            <dd className="numeric">{formatCount(newCount)}건</dd>
          </div>
          {viewMode === 'developer' && (
            <div>
              <dt>검사 주소</dt>
              <dd className="mono wrap">{state.targetUrl}</dd>
            </div>
          )}
        </dl>
      </section>

      {state.analyzerErrors.length > 0 && (
        <section className="analyzer-errors card" aria-label="일부 확인하지 못한 내용">
          <h2>
            <Icon name="warning" /> 일부 항목을 끝까지 확인하지 못했습니다
          </h2>
          <ul>
            {state.analyzerErrors.slice(0, 6).map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
          {state.analyzerErrors.length > 6 && (
            <p className="muted">그 외 {state.analyzerErrors.length - 6}건이 더 있습니다.</p>
          )}
        </section>
      )}

      <section className="priorities card" aria-label="먼저 확인할 사항">
        <header>
          <h2>먼저 확인할 사항</h2>
          <Button variant="ghost" size="sm" onClick={onOpenFindings}>
            전체 보기 <Icon name="chevron-right" size={13} />
          </Button>
        </header>
        {priorities.length ? (
          <ol className="priority-list">
            {priorities.map((finding, index) => (
              <li key={finding.id}>
                <button type="button" onClick={() => onSelect(finding)}>
                  <span className="priority-rank numeric" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="priority-main">
                    <strong>{ruleLabelKo(finding.ruleId, finding.category)}</strong>
                    <small>{benefitText(finding)}</small>
                  </span>
                  <span className="priority-tags">
                    <span className={`pill pill-sev-${finding.severity}`}>
                      {severityKo[finding.severity]}
                    </span>
                    <span className="muted">{categoryKo[finding.category]}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            icon={scanning ? 'refresh' : 'check'}
            title={scanning ? '결과를 모으는 중입니다…' : '지금 조치할 항목이 없습니다'}
            description={
              scanning
                ? '분석이 끝나면 우선순위가 여기에 표시됩니다.'
                : '문제가 발견되지 않았거나 모두 해결 표시되었습니다. 결과가 없다고 해서 사이트의 보안이 완전히 증명된 것은 아닙니다.'
            }
          />
        )}
      </section>
    </div>
  );
}
