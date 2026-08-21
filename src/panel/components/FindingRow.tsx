import React from 'react';
import type { Finding } from '../../types/finding';
import { categoryKo, confidenceKo, localizeFinding, severityKo } from '../../ui/korean';
import { statusKo } from '../../ui/findingText';
import type { ViewMode } from '../../ui/preferences';

export interface FindingRowProps {
  finding: Finding;
  selected: boolean;
  viewMode: ViewMode;
  isNew: boolean;
  onSelect: () => void;
}

/**
 * 목록 항목. 리스트 의미를 유지하기 위해 li 안의 버튼 하나로 구성하고,
 * 중요도는 색상과 텍스트 라벨을 함께 보여 줍니다.
 */
export function FindingRow({
  finding,
  selected,
  viewMode,
  isNew,
  onSelect,
}: FindingRowProps): React.JSX.Element {
  const shown = localizeFinding(finding);
  return (
    <li>
      <button
        type="button"
        className={`finding-row ${selected ? 'is-selected' : ''} ${
          finding.status === 'resolved' ? 'is-resolved' : ''
        }`}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <span className={`pill pill-sev-${finding.severity}`}>{severityKo[finding.severity]}</span>
        <span className="finding-main">
          <strong>
            {shown.title}
            {finding.occurrences > 1 && <em className="finding-count">{finding.occurrences}건</em>}
          </strong>
          <small>{viewMode === 'developer' ? finding.evidence.summary : shown.description}</small>
          {viewMode === 'developer' && (
            <code className="finding-rule mono truncate">
              {finding.ruleId}
              {finding.selector ? ` · ${finding.selector}` : ''}
            </code>
          )}
        </span>
        <span className="finding-tags">
          {isNew && <span className="pill finding-new">새 문제</span>}
          {finding.status !== 'open' && (
            <span className="pill finding-status">{statusKo[finding.status]}</span>
          )}
          <span className="pill">{confidenceKo[finding.confidence]}</span>
          <span className="muted finding-category">{categoryKo[finding.category]}</span>
        </span>
      </button>
    </li>
  );
}
