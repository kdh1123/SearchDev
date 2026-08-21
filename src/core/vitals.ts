/**
 * Core Web Vitals 판정 기준.
 *
 * 임계값은 web.dev가 공개한 Core Web Vitals 기준(LCP/CLS/INP)과 관련 지표 문서(FCP/TTFB)를 그대로
 * 사용합니다. 자체적으로 만든 기준이 아니며, 출처를 화면에서도 함께 안내합니다.
 * https://web.dev/articles/vitals
 */

export type VitalKey = 'ttfb' | 'fcp' | 'lcp' | 'cls' | 'inp';
export type VitalRating = 'good' | 'needs-improvement' | 'poor';

export interface VitalDefinition {
  key: VitalKey;
  /** 개발자에게 익숙한 축약어 */
  short: string;
  /** 비개발자용 이름 */
  name: string;
  /** 이 값이 무엇을 뜻하는지 */
  plain: string;
  unit: 'ms' | 'score';
  /** good 상한, needs-improvement 상한 */
  thresholds: [number, number];
  /** 값이 비어 있을 때 알려 줄 흔한 이유 */
  missingReason: string;
  reference: string;
}

export const vitalDefinitions: Record<VitalKey, VitalDefinition> = {
  ttfb: {
    key: 'ttfb',
    short: 'TTFB',
    name: '서버 첫 응답 시간',
    plain:
      '주소를 연 뒤 서버가 첫 응답을 보내기까지 걸린 시간입니다. 길면 서버나 연결이 느린 것입니다.',
    unit: 'ms',
    thresholds: [800, 1_800],
    missingReason:
      '이 페이지의 최초 이동 기록이 없으면 측정되지 않습니다. 새로고침 후 검사를 실행해 보세요.',
    reference: 'https://web.dev/articles/ttfb',
  },
  fcp: {
    key: 'fcp',
    short: 'FCP',
    name: '첫 화면 표시 시간',
    plain: '무언가가 처음으로 화면에 그려지기까지 걸린 시간입니다.',
    unit: 'ms',
    thresholds: [1_800, 3_000],
    missingReason: '검사를 시작할 때 이미 화면이 그려져 있었다면 브라우저가 값을 남기지 않습니다.',
    reference: 'https://web.dev/articles/fcp',
  },
  lcp: {
    key: 'lcp',
    short: 'LCP',
    name: '주요 내용 표시 시간',
    plain:
      '가장 큰 이미지나 글이 표시되기까지 걸린 시간입니다. 사용자가 "다 열렸다"고 느끼는 시점에 가깝습니다.',
    unit: 'ms',
    thresholds: [2_500, 4_000],
    missingReason:
      '페이지가 배경 탭에서 열렸거나 검사를 늦게 시작하면 브라우저가 값을 제공하지 않습니다.',
    reference: 'https://web.dev/articles/lcp',
  },
  cls: {
    key: 'cls',
    short: 'CLS',
    name: '화면 밀림 정도',
    plain: '읽는 도중 요소가 갑자기 움직인 정도입니다. 값이 클수록 잘못 누르기 쉬워집니다.',
    unit: 'score',
    thresholds: [0.1, 0.25],
    missingReason: '레이아웃이 전혀 움직이지 않았다면 0으로 표시됩니다.',
    reference: 'https://web.dev/articles/cls',
  },
  inp: {
    key: 'inp',
    short: 'INP',
    name: '조작 반응 시간',
    plain: '클릭이나 입력 뒤 화면이 반응하기까지 걸린 시간입니다.',
    unit: 'ms',
    thresholds: [200, 500],
    missingReason:
      '검사 중에 클릭이나 입력이 없었으면 측정되지 않습니다. 페이지를 몇 번 조작해 보세요.',
    reference: 'https://web.dev/articles/inp',
  },
};

export const vitalOrder: VitalKey[] = ['ttfb', 'fcp', 'lcp', 'cls', 'inp'];

export function rateVital(key: VitalKey, value: number | undefined): VitalRating | null {
  if (value === undefined || !Number.isFinite(value)) return null;
  const [good, acceptable] = vitalDefinitions[key].thresholds;
  if (value <= good) return 'good';
  return value <= acceptable ? 'needs-improvement' : 'poor';
}

export const vitalRatingKo: Record<VitalRating, string> = {
  good: '좋음',
  'needs-improvement': '개선 필요',
  poor: '느림',
};

export function formatVital(key: VitalKey, value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '측정 안 됨';
  return vitalDefinitions[key].unit === 'score'
    ? value.toFixed(3)
    : `${Math.round(value).toLocaleString('ko-KR')} ms`;
}

export function describeThresholds(key: VitalKey): string {
  const { thresholds, unit } = vitalDefinitions[key];
  const format = (value: number): string => (unit === 'score' ? String(value) : `${value}ms`);
  return `${format(thresholds[0])} 이하 좋음 · ${format(thresholds[1])} 이하 개선 필요 · 초과 시 느림`;
}
