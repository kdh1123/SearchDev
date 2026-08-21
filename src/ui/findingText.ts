import type { Finding, FindingStatus } from '../types/finding';
import {
  categoryKo,
  confidenceKo,
  localizeFinding,
  severityExplanation,
  severityKo,
} from './korean';

export const statusKo: Record<FindingStatus, string> = {
  open: '확인 전',
  acknowledged: '확인함',
  resolved: '해결함',
};

export const statusHelp: Record<FindingStatus, string> = {
  open: '아직 검토하지 않은 항목입니다.',
  acknowledged: '내용을 확인했고 담당자에게 전달했거나 검토 중인 항목입니다.',
  resolved: '조치를 마쳤다고 표시한 항목입니다. 다시 검사하면 실제 해결 여부를 확인할 수 있습니다.',
};

/** 담당자에게 그대로 전달할 수 있는 쉬운 말 설명입니다. 기술 식별자를 넣지 않습니다. */
export function plainCopyText(finding: Finding): string {
  const shown = localizeFinding(finding);
  return [
    `[${severityKo[finding.severity]} · ${categoryKo[finding.category]}] ${shown.title}`,
    '',
    `무엇이 문제인가요?  ${shown.description}`,
    `왜 확인해야 하나요?  ${shown.whyItMatters}`,
    `현재 위험 정도  ${severityKo[finding.severity]} — ${severityExplanation[finding.severity]}`,
    `요청할 내용  ${shown.recommendation}`,
    `확인 근거  ${finding.evidence.summary} (${confidenceKo[finding.confidence]})`,
    `발견 위치  ${finding.url}`,
  ].join('\n');
}

/** 개발자가 바로 재현·수정에 쓸 수 있는 기술 정보입니다. */
export function technicalCopyText(finding: Finding): string {
  const lines = [
    `ruleId: ${finding.ruleId}`,
    `fingerprint: ${finding.fingerprint}`,
    `severity: ${finding.severity} / confidence: ${finding.confidence} / category: ${finding.category}`,
    `status: ${finding.status} / occurrences: ${finding.occurrences}`,
    `url: ${finding.url}`,
  ];
  if (finding.selector) lines.push(`selector: ${finding.selector}`);
  if (finding.sourceFile)
    lines.push(
      `source: ${finding.sourceFile}${finding.line ? `:${finding.line}` : ''}${
        finding.column ? `:${finding.column}` : ''
      }`,
    );
  if (finding.requestId) lines.push(`requestId: ${finding.requestId}`);
  lines.push(`evidence: ${finding.evidence.summary}`);
  if (finding.evidence.metadata)
    lines.push(`metadata: ${JSON.stringify(finding.evidence.metadata)}`);
  if (finding.evidence.snippet) lines.push(`snippet:\n${finding.evidence.snippet}`);
  if (finding.references.length) lines.push(`references: ${finding.references.join(' ')}`);
  return lines.join('\n');
}

/** 발견 위치를 한 줄로 요약합니다. */
export function locationText(finding: Finding): string {
  const source = finding.sourceFile ?? finding.url;
  const line = finding.line ? `:${finding.line}${finding.column ? `:${finding.column}` : ''}` : '';
  return `${source}${line}`;
}

/** 이 항목을 해결하면 무엇이 좋아지는지 분야별로 알려 줍니다. */
export function benefitText(finding: Finding): string {
  switch (finding.category) {
    case 'Errors':
      return '고치면 화면이 도중에 멈추거나 기능이 동작하지 않는 상황이 줄어듭니다.';
    case 'Performance':
      return '고치면 화면이 더 빨리 표시되고 조작 반응이 빨라집니다.';
    case 'Accessibility':
      return '고치면 화면 읽기 도구나 키보드만 쓰는 사용자도 같은 기능을 쓸 수 있습니다.';
    case 'Security':
      return '고치면 다른 문제와 겹쳤을 때 피해가 커지는 것을 막는 보호막이 하나 늘어납니다.';
    case 'Privacy':
      return '고치면 민감한 정보가 브라우저에 남아 노출될 가능성이 줄어듭니다.';
    case 'Network':
      return '고치면 서버와의 통신 오류로 데이터가 비거나 잘못 표시되는 일이 줄어듭니다.';
    case 'JavaScript':
      return '고치면 입력값에 따라 의도하지 않은 코드가 실행될 여지가 줄어듭니다.';
    case 'DOM':
      return '고치면 화면 구조가 예측 가능해져 스크립트와 스타일이 엉뚱한 요소를 건드리지 않습니다.';
  }
}
