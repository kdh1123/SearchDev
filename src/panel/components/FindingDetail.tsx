import React, { useId } from 'react';
import type { Finding, FindingStatus } from '../../types/finding';
import { findingStatuses } from '../../types/finding';
import {
  categoryKo,
  confidenceKo,
  localizeFinding,
  ruleLabelKo,
  severityExplanation,
  severityKo,
} from '../../ui/korean';
import {
  benefitText,
  locationText,
  plainCopyText,
  statusHelp,
  statusKo,
  technicalCopyText,
} from '../../ui/findingText';
import { Button, IconButton } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { useFocusTrap } from '../../ui/hooks/useFocusTrap';
import type { ViewMode } from '../../ui/preferences';

export interface FindingDetailProps {
  finding: Finding;
  viewMode: ViewMode;
  isNew: boolean;
  position: { index: number; total: number };
  canHighlight: boolean;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onCopy: (text: string, label: string) => void;
  onStatusChange: (status: FindingStatus) => void;
  onSuppress: () => void;
  onHighlight: () => void;
}

export function FindingDetail({
  finding,
  viewMode,
  isNew,
  position,
  canHighlight,
  onClose,
  onPrevious,
  onNext,
  onCopy,
  onStatusChange,
  onSuppress,
  onHighlight,
}: FindingDetailProps): React.JSX.Element {
  const titleId = useId();
  const statusName = useId();
  const containerRef = useFocusTrap<HTMLDivElement>(true, onClose);
  const shown = localizeFinding(finding);
  const developer = viewMode === 'developer';
  return (
    <aside
      className="drawer"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      ref={containerRef}
      tabIndex={-1}
    >
      <header className="drawer-head">
        <div className="drawer-nav">
          <IconButton label="이전 발견 사항" onClick={onPrevious} disabled={position.total < 2}>
            <Icon name="chevron-left" />
          </IconButton>
          <span className="muted numeric">
            {position.index + 1} / {position.total}
          </span>
          <IconButton label="다음 발견 사항" onClick={onNext} disabled={position.total < 2}>
            <Icon name="chevron-right" />
          </IconButton>
          <IconButton label="상세 설명 닫기" onClick={onClose} className="drawer-close">
            <Icon name="close" />
          </IconButton>
        </div>
        <div className="drawer-title">
          <div className="drawer-badges">
            <span className={`pill pill-sev-${finding.severity}`}>
              {severityKo[finding.severity]}
            </span>
            <span className="pill">{confidenceKo[finding.confidence]}</span>
            <span className="pill">{categoryKo[finding.category]}</span>
            {isNew && <span className="pill finding-new">새 문제</span>}
          </div>
          <h2 id={titleId}>{shown.title}</h2>
        </div>
      </header>

      <div className="drawer-body">
        <section>
          <h3>무슨 일이 발견됐나요?</h3>
          <p>{shown.description}</p>
        </section>
        <section>
          <h3>왜 중요한가요?</h3>
          <p>{shown.whyItMatters}</p>
        </section>
        <section>
          <h3>고치면 무엇이 좋아지나요?</h3>
          <p>{benefitText(finding)}</p>
        </section>
        <section>
          <h3>현재 위험 정도</h3>
          <p>
            <strong className={`sev-${finding.severity}`}>{severityKo[finding.severity]}</strong> —{' '}
            {severityExplanation[finding.severity]}
          </p>
          <p className="muted">
            근거의 확인 정도는 <strong>{confidenceKo[finding.confidence]}</strong>입니다.
            SearchDev는 공격을 시도하지 않고 관찰한 내용만 표시합니다.
          </p>
        </section>
        <section>
          <h3>개발자에게 무엇을 요청하면 되나요?</h3>
          <p>{shown.recommendation}</p>
        </section>

        <fieldset className="drawer-status">
          <legend>처리 상태</legend>
          <div role="radiogroup" aria-label="처리 상태">
            {findingStatuses.map((status) => (
              <label key={status} className={finding.status === status ? 'is-selected' : ''}>
                <input
                  type="radio"
                  name={statusName}
                  checked={finding.status === status}
                  onChange={() => onStatusChange(status)}
                />
                {statusKo[status]}
              </label>
            ))}
          </div>
          <small className="muted">{statusHelp[finding.status]}</small>
        </fieldset>

        <details className="drawer-technical" open={developer}>
          <summary>
            기술 정보 {developer ? '' : '(개발자용)'}
            <span className="muted"> — 규칙 ID, 위치, 원시 근거</span>
          </summary>
          <dl>
            <div>
              <dt>규칙</dt>
              <dd>
                <code className="mono wrap">{finding.ruleId}</code>
                <span className="muted"> {ruleLabelKo(finding.ruleId, finding.category)}</span>
              </dd>
            </div>
            <div>
              <dt>위치</dt>
              <dd className="mono wrap">{locationText(finding)}</dd>
            </div>
            {finding.selector && (
              <div>
                <dt>화면 요소</dt>
                <dd className="mono wrap">{finding.selector}</dd>
              </div>
            )}
            <div>
              <dt>근거</dt>
              <dd className="wrap">{finding.evidence.summary}</dd>
            </div>
            {finding.evidence.metadata && (
              <div>
                <dt>세부 값</dt>
                <dd className="mono wrap">
                  {Object.entries(finding.evidence.metadata)
                    .map(([key, value]) => `${key}=${String(value)}`)
                    .join('  ')}
                </dd>
              </div>
            )}
            <div>
              <dt>지문 · 발생</dt>
              <dd className="mono">
                {finding.fingerprint} · {finding.occurrences}회
              </dd>
            </div>
          </dl>
          {finding.evidence.snippet && <pre className="wrap">{finding.evidence.snippet}</pre>}
          {finding.references.length > 0 && (
            <ul className="drawer-refs">
              {finding.references.map((reference) => (
                <li key={reference}>
                  <a href={reference} target="_blank" rel="noreferrer noopener">
                    {reference}
                    <Icon name="external" size={12} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </details>
      </div>

      <footer className="drawer-foot">
        {finding.selector && (
          <Button
            onClick={onHighlight}
            disabled={!canHighlight}
            disabledReason="현재 페이지와 연결되어 있을 때만 사용할 수 있습니다."
          >
            <Icon name="target" /> 화면에서 찾기
          </Button>
        )}
        <Button onClick={() => onCopy(plainCopyText(finding), '쉬운 설명')}>
          <Icon name="copy" /> 쉬운 설명 복사
        </Button>
        <Button onClick={() => onCopy(technicalCopyText(finding), '기술 정보')}>
          <Icon name="copy" /> 기술 정보 복사
        </Button>
        <Button variant="ghost" onClick={onSuppress}>
          이 규칙 숨기기
        </Button>
      </footer>
    </aside>
  );
}
