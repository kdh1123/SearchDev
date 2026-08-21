import { useCallback } from 'react';

/** 클립보드 복사와 결과 알림을 한곳에서 처리합니다. 복사가 막힌 환경에서도 조용히 실패하지 않습니다. */
export function useCopy(
  notify: (tone: 'success' | 'error', message: string) => void,
): (text: string, label: string) => Promise<void> {
  return useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        notify('success', `${label}을(를) 복사했습니다.`);
      } catch {
        notify('error', `${label}을(를) 복사하지 못했습니다. 내용을 직접 선택해 복사해 주세요.`);
      }
    },
    [notify],
  );
}
