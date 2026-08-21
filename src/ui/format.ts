/** 사람이 읽기 쉬운 표시 형식 모음. 모든 화면이 같은 규칙으로 숫자를 보여 주도록 한곳에 모읍니다. */

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1) return '1 ms 미만';
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(ms < 10_000 ? 2 : 1)}초`;
  const minutes = Math.floor(ms / 60_000);
  return `${minutes}분 ${Math.round((ms % 60_000) / 1_000)}초`;
}

export function formatCount(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('ko-KR') : '—';
}

export function formatTime(timestamp: number | undefined): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '—';
  return new Date(timestamp).toLocaleTimeString('ko-KR');
}

export function formatDateTime(timestamp: number | undefined): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '—';
  return new Date(timestamp).toLocaleString('ko-KR');
}

/** 설정 화면에서 byte 입력값 옆에 붙이는 보조 설명입니다. */
export function describeBytes(bytes: number): string {
  return `${formatBytes(bytes)} (${formatCount(bytes)} byte)`;
}

/** 긴 주소를 표에서 읽기 쉽게 줄입니다. 원본은 title과 상세 패널에서 그대로 확인할 수 있습니다. */
export function shortenUrl(raw: string, maxLength = 80): string {
  if (raw.length <= maxLength) return raw;
  try {
    const url = new URL(raw);
    const tail = `${url.pathname}${url.search}`;
    const room = maxLength - url.host.length - 3;
    if (room > 12)
      return `${url.host}${tail.length > room ? `…${tail.slice(tail.length - room)}` : tail}`;
  } catch {
    /* 주소 형식이 아니면 아래에서 단순히 자릅니다. */
  }
  return `${raw.slice(0, maxLength - 1)}…`;
}

/** 통신 기록의 MIME 값을 비개발자도 이해할 수 있는 분류로 바꿉니다. */
export function resourceKind(mimeType: string): string {
  const mime = mimeType.toLowerCase();
  if (!mime) return '알 수 없음';
  if (mime.includes('html')) return '문서';
  if (mime.includes('javascript') || mime.includes('ecmascript')) return '스크립트';
  if (mime.includes('css')) return '스타일';
  if (mime.startsWith('image/')) return '이미지';
  if (mime.startsWith('font/') || mime.includes('font')) return '글꼴';
  if (mime.startsWith('video/') || mime.startsWith('audio/')) return '미디어';
  if (mime.includes('json') || mime.includes('xml')) return '데이터';
  return '기타';
}

export const resourceKinds = [
  '문서',
  '스크립트',
  '스타일',
  '이미지',
  '글꼴',
  '미디어',
  '데이터',
  '기타',
  '알 수 없음',
] as const;
