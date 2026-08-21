import type { Confidence, Finding, FindingCategory, ScanPhase, Severity } from '../types/finding';

export const severityKo: Record<Severity, string> = {
  Critical: '치명적',
  High: '높음',
  Medium: '보통',
  Low: '낮음',
  Info: '안내',
};
export const severityExplanation: Record<Severity, string> = {
  Critical: '서비스 중단이나 매우 큰 피해로 이어질 수 있어 즉시 확인이 필요합니다.',
  High: '사용자 경험이나 보호 수준에 큰 영향을 줄 수 있어 우선 확인이 필요합니다.',
  Medium: '영향이 나타날 수 있으므로 가까운 시일 안에 확인하는 것이 좋습니다.',
  Low: '직접적인 영향은 작지만 품질 개선을 위해 확인할 항목입니다.',
  Info: '문제로 단정하지 않으며 현재 설정을 이해하기 위한 참고 정보입니다.',
};
export const confidenceKo: Record<Confidence, string> = {
  Confirmed: '확인됨',
  Likely: '가능성 높음',
  Potential: '검토 필요',
};
export const categoryKo: Record<FindingCategory, string> = {
  Errors: '오류',
  Network: '통신',
  DOM: '화면 구조',
  Accessibility: '접근성',
  Security: '보안',
  Privacy: '개인정보',
  Performance: '성능',
  JavaScript: '자바스크립트',
};
export const phaseKo: Record<ScanPhase, string> = {
  Recording: '기록 중',
  Stopped: '중지됨',
  Reloading: '새로고침 중',
  Analyzing: '분석 중',
  Completed: '검사 완료',
};

type Copy = Pick<Finding, 'title' | 'description' | 'whyItMatters' | 'recommendation'>;
const copies: Record<string, Copy> = {
  'dom.duplicate-id': {
    title: '화면 요소의 ID가 중복됨',
    description: '하나의 ID를 여러 화면 요소가 함께 사용합니다.',
    whyItMatters: '라벨 연결과 화면 이동, 스크립트 동작이 엉뚱한 요소를 가리킬 수 있습니다.',
    recommendation: '각 요소에 서로 다른 ID를 지정하세요.',
  },
  'a11y.image-alt': {
    title: '이미지 설명이 없음',
    description: '이미지의 내용을 대신 알려 줄 글이 없습니다.',
    whyItMatters: '화면 읽기 도구를 사용하는 사람은 이미지의 목적을 알 수 없습니다.',
    recommendation: '의미 있는 대체 문구를 넣고 장식용 이미지는 빈 alt 속성을 사용하세요.',
  },
  'a11y.button-name': {
    title: '버튼 이름이 없음',
    description: '버튼에 읽을 수 있는 이름이나 문구가 없습니다.',
    whyItMatters: '보조 기술 사용자는 버튼의 기능을 알 수 없습니다.',
    recommendation: '버튼에 보이는 글자 또는 정확한 aria-label을 추가하세요.',
  },
  'a11y.input-label': {
    title: '입력란 설명이 없음',
    description: '입력란과 연결된 안내 문구를 찾지 못했습니다.',
    whyItMatters: '사용자가 무엇을 입력해야 하는지 이해하기 어렵습니다.',
    recommendation: 'label을 입력란과 연결하거나 적절한 접근성 이름을 추가하세요.',
  },
  'a11y.iframe-title': {
    title: '삽입 화면의 제목이 없음',
    description: '페이지 안에 삽입된 화면에 이름이 없습니다.',
    whyItMatters: '화면 읽기 도구 사용자가 삽입 화면의 목적을 구분하기 어렵습니다.',
    recommendation: '간결하고 정확한 title 속성을 추가하세요.',
  },
  'a11y.heading-order': {
    title: '제목 단계가 건너뜀',
    description: '제목 구조가 한 단계 이상 갑자기 건너뜁니다.',
    whyItMatters: '문서 구조를 따라 이동하는 사용자가 내용을 이해하기 어려워집니다.',
    recommendation: 'h1부터 순서에 맞게 제목 단계를 구성하세요.',
  },
  'dom.broken-image': {
    title: '불러오지 못한 이미지',
    description: '브라우저가 이미지를 표시하지 못했습니다.',
    whyItMatters: '중요한 정보가 보이지 않거나 사이트가 망가져 보일 수 있습니다.',
    recommendation: '이미지 주소, 서버 응답 상태와 파일 형식을 확인하세요.',
  },
  'dom.empty-href': {
    title: '이동 주소가 없는 링크',
    description: '링크가 실제 이동할 주소를 가지고 있지 않습니다.',
    whyItMatters: '키보드 사용자에게 혼란스러운 이동 항목이 됩니다.',
    recommendation: '동작이라면 버튼을, 이동이라면 올바른 링크 주소를 사용하세요.',
  },
  'errors.runtime': {
    title: '자바스크립트 실행 오류',
    description: '페이지 실행 중 처리되지 않은 오류가 발생했습니다.',
    whyItMatters: '일부 화면이나 기능이 멈출 수 있습니다.',
    recommendation: '오류가 난 코드와 입력값을 확인하고 실패 상황을 안전하게 처리하세요.',
  },
  'errors.resource': {
    title: '파일 불러오기 오류',
    description: '이미지·스크립트·스타일 같은 파일을 불러오지 못했습니다.',
    whyItMatters: '화면이나 기능 일부가 정상적으로 작동하지 않을 수 있습니다.',
    recommendation: '파일 주소, 서버 응답, 보안 정책과 파일 형식을 확인하세요.',
  },
  'errors.unhandled-rejection': {
    title: '비동기 작업 오류가 처리되지 않음',
    description: '백그라운드 작업 실패를 처리하는 코드가 없습니다.',
    whyItMatters: '화면 상태가 멈추거나 잘못 표시될 수 있습니다.',
    recommendation: '실패를 catch로 처리하고 사용자가 다시 시도할 수 있게 하세요.',
  },
  'network.http-error': {
    title: '서버 요청 오류',
    description: '서버가 오류 상태 코드로 응답했습니다.',
    whyItMatters: '화면의 데이터나 기능이 작동하지 않을 수 있습니다.',
    recommendation: '요청 주소와 서버 기록, 화면의 오류 처리를 확인하세요.',
  },
  'network.failed': {
    title: '통신 요청 실패',
    description: '서버 응답을 받지 못했습니다.',
    whyItMatters: '인터넷 연결, 주소, 보안 설정 등의 문제일 수 있습니다.',
    recommendation: '개발자 도구의 네트워크 상세 정보와 서버 연결 상태를 확인하세요.',
  },
  'network.slow': {
    title: '느린 통신 요청',
    description: '설정한 기준보다 응답이 오래 걸렸습니다.',
    whyItMatters: '화면 표시와 조작 가능 시점이 늦어집니다.',
    recommendation: '서버 처리 시간, 파일 크기와 요청 순서를 점검하세요.',
  },
  'network.large-resource': {
    title: '용량이 큰 파일',
    description: '파일 크기가 설정한 기준을 넘었습니다.',
    whyItMatters: '데이터 사용량이 늘고 화면이 늦게 표시될 수 있습니다.',
    recommendation: '압축·크기 조절·나눠 불러오기·지연 로딩을 적용하세요.',
  },
  'network.duplicate': {
    title: '같은 요청이 반복됨',
    description: '같은 주소와 방식의 요청이 캐시 없이 여러 번 발생했습니다.',
    whyItMatters: '데이터와 서버 작업을 불필요하게 사용합니다.',
    recommendation: '중복 호출을 합치고 캐시를 사용하세요.',
  },
  'network.redirect': {
    title: '다른 주소로 이동한 요청',
    description: '요청이 한 번에 끝나지 않고 다른 주소로 이동했습니다.',
    whyItMatters: '이동 단계가 많으면 화면 표시가 느려질 수 있습니다.',
    recommendation: '불필요한 중간 이동을 줄이고 목적지 주소를 검증하세요.',
  },
  'network.mixed-content': {
    title: '안전하지 않은 HTTP 파일 요청',
    description: 'HTTPS 페이지가 암호화되지 않은 HTTP 파일을 요청했습니다.',
    whyItMatters: '파일이 차단되거나 전송 중 바뀔 수 있습니다.',
    recommendation: '모든 파일을 HTTPS 주소로 제공하세요.',
  },
  'headers.potential-cors': {
    title: '다른 사이트 요청 허용 설정 검토 필요',
    description: '다른 사이트의 요청을 허용하는 서버 설정에서 위험할 수 있는 조합을 찾았습니다.',
    whyItMatters:
      '잘못된 허용 설정은 로그인된 사용자의 자료가 의도하지 않은 사이트로 전달될 가능성을 높입니다.',
    recommendation:
      '허용할 사이트 주소를 정확히 지정하고, 와일드카드(*)와 인증 정보 허용을 함께 사용하지 마세요.',
  },
  'javascript.ast-source-sink': {
    title: '위험 기능으로 이어질 수 있는 데이터 흐름',
    description:
      '페이지 입력이 HTML 또는 코드 실행 기능으로 이어질 가능성을 구문 구조에서 찾았습니다.',
    whyItMatters:
      '입력값이 안전하게 정리되지 않으면 화면 변조나 스크립트 실행으로 이어질 수 있습니다.',
    recommendation: '검증된 정제 기능을 적용하고 안전한 DOM API로 교체하세요.',
  },
};

export function localizeFinding(finding: Finding): Finding {
  const exact = copies[finding.ruleId];
  if (exact) return { ...finding, ...exact };
  if (finding.ruleId.startsWith('headers.missing.'))
    return {
      ...finding,
      title: '필수 보안 응답 설정이 없음',
      description: '서버 응답에서 권장 보안 설정을 찾지 못했습니다.',
      whyItMatters: '브라우저의 추가 보호 기능을 충분히 사용하지 못합니다.',
      recommendation: '개발 담당자가 표시된 HTTP 응답 헤더를 서버에 설정하도록 하세요.',
    };
  if (finding.ruleId.startsWith('javascript.'))
    return {
      ...finding,
      title: '자바스크립트 코드 검토 필요',
      description: '외부 입력과 함께 사용하면 위험할 수 있는 코드 기능을 찾았습니다.',
      whyItMatters: '입력값에 따라 의도하지 않은 화면이나 코드가 실행될 수 있습니다.',
      recommendation: '입력값의 출처를 확인하고 안전한 API와 검증된 정제 기능을 사용하세요.',
    };
  if (finding.category === 'Security')
    return {
      ...finding,
      title: '보안 설정 검토 필요',
      description: '브라우저에서 확인할 수 있는 보안 설정 또는 코드 사용 방식을 검토해야 합니다.',
      whyItMatters: '잘못된 설정이 다른 문제와 결합되면 사이트 보호 수준이 낮아질 수 있습니다.',
      recommendation: '표시된 근거와 위치를 개발 담당자가 확인하고 최소 권한 원칙으로 설정하세요.',
    };
  if (finding.category === 'Performance')
    return {
      ...finding,
      title: '사이트 속도 개선 항목',
      description: '화면 표시나 통신 속도에 부담을 줄 수 있는 항목을 찾았습니다.',
      whyItMatters: '사용자가 화면을 기다리는 시간이 길어지고 조작이 늦게 반응할 수 있습니다.',
      recommendation: '표시된 파일 또는 화면 구조를 줄이고 필요한 내용만 나누어 불러오세요.',
    };
  if (finding.category === 'Privacy')
    return {
      ...finding,
      title: '개인정보 관련 저장 항목 검토',
      description: '브라우저 저장 공간에서 민감한 정보일 가능성이 있는 이름을 찾았습니다.',
      whyItMatters:
        '브라우저 저장 정보는 페이지 내 코드가 읽을 수 있어 노출 범위를 확인해야 합니다.',
      recommendation:
        '민감한 값은 브라우저 저장 공간에 보관하지 말고 서버 측 보호 방식을 사용하세요.',
    };
  if (finding.category === 'Network')
    return {
      ...finding,
      title: '서버 통신 설정 검토 필요',
      description: '브라우저와 서버 사이의 통신에서 확인이 필요한 항목을 찾았습니다.',
      whyItMatters: '통신 오류나 잘못된 응답 설정은 화면 기능과 보안에 영향을 줄 수 있습니다.',
      recommendation: '표시된 요청 주소, 상태 코드와 서버 응답 설정을 확인하세요.',
    };
  return finding;
}

/**
 * 점수 감점 원인을 한 줄로 보여 줄 때 쓰는 규칙 이름입니다.
 * 키는 규칙 묶음 식별자(`headers.missing` 등)이며, 없으면 분야 이름으로 대체합니다.
 */
const ruleFamilyKo: Record<string, string> = {
  'a11y.image-alt': '이미지 대체 문구 없음',
  'a11y.input-label': '입력란 설명 없음',
  'a11y.button-name': '버튼 이름 없음',
  'a11y.iframe-title': '삽입 화면 제목 없음',
  'a11y.heading-order': '제목 단계 건너뜀',
  'dom.duplicate-id': '화면 요소 ID 중복',
  'dom.broken-image': '불러오지 못한 이미지',
  'dom.empty-href': '이동 주소 없는 링크',
  'errors.runtime': '자바스크립트 실행 오류',
  'errors.resource': '파일 불러오기 오류',
  'errors.unhandled-rejection': '처리되지 않은 비동기 오류',
  'network.http-error': '서버 요청 오류',
  'network.failed': '통신 요청 실패',
  'network.slow': '느린 통신 요청',
  'network.large-resource': '용량이 큰 파일',
  'network.duplicate': '같은 요청 반복',
  'network.redirect': '주소 이동 발생',
  'network.mixed-content': '안전하지 않은 HTTP 요청',
  'network.missing-content-type': '파일 종류 정보 없음',
  'headers.missing': '보안 응답 설정 누락',
  'headers.weak-csp': '느슨한 콘텐츠 보안 정책',
  'headers.potential-cors': '다른 사이트 요청 허용 설정',
  'cookies.missing-secure': '쿠키 Secure 설정 없음',
  'cookies.missing-httponly': '스크립트가 읽을 수 있는 쿠키',
  'cookies.samesite-none': '교차 사이트 허용 쿠키',
  'privacy.sensitive-storage': '민감할 수 있는 브라우저 저장 항목',
  'performance.dom-size': '화면 요소가 너무 많음',
  'performance.dom-depth': '화면 구조가 너무 깊음',
  'security.javascript-url': '자바스크립트 실행 링크',
  'security.blank-opener': '새 탭 링크 보호 설정 없음',
  'security.iframe-sandbox': '삽입 화면 권한 제한 없음',
  'security.external-resource-sri': '외부 파일 무결성 검증 없음',
  'security.insecure-form-action': 'HTTP로 전송하는 입력 양식',
  'security.inline-handler': 'HTML 안에 직접 쓴 스크립트',
  'javascript.source-sink': '위험 기능으로 이어질 수 있는 코드',
  'javascript.dangerous-sink': '위험 기능으로 이어질 수 있는 코드',
  'javascript.ast-source-sink': '위험 기능으로 이어지는 데이터 흐름',
  'javascript.postmessage-wildcard': '수신자를 제한하지 않은 메시지 전송',
  'javascript.source-map': '소스맵 주소 노출',
};

export function ruleLabelKo(ruleId: string, category: FindingCategory): string {
  return ruleFamilyKo[ruleId] ?? `${categoryKo[category]} 항목`;
}

export const glossary: Record<string, string> = {
  '사이트 건강 점수':
    '발견된 문제를 규칙 단위로 묶어, 영향의 크기(중요도)와 근거의 확실성(확인 정도)을 곱해 감점한 참고 점수입니다. ' +
    '같은 문제가 여러 번 나와도 감점은 완만하게만 늘어나고, 안내 수준 항목은 감점하지 않습니다. 보안 인증 점수가 아닙니다.',
  HTTP: '브라우저와 서버가 자료를 주고받는 통신 규칙입니다.',
  DOM: '브라우저가 이해하는 화면 요소의 구조입니다.',
  iframe: '현재 페이지 안에 다른 페이지를 삽입하는 화면 영역입니다.',
  '섀도우 DOM': '웹 구성요소 내부를 바깥 화면과 분리해 관리하는 숨은 화면 구조입니다.',
  CSP: '허용된 스크립트와 파일 출처를 제한하는 브라우저 보안 규칙입니다.',
  CORS: '다른 사이트 사이의 자료 요청을 허용하거나 제한하는 브라우저 규칙입니다.',
  LCP: '화면의 주요 내용이 표시될 때까지 걸린 시간입니다.',
  CLS: '화면 요소가 예상치 못하게 움직인 정도입니다.',
  INP: '클릭이나 입력 후 화면이 반응할 때까지 걸린 시간입니다.',
  SARIF: '코드 검사 결과를 여러 개발 도구에서 함께 읽을 수 있게 만든 표준 파일 형식입니다.',
};
