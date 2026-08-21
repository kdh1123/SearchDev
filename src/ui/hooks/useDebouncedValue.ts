import { useEffect, useState } from 'react';

/** 검색어처럼 빠르게 바뀌는 값이 무거운 필터링을 매 입력마다 다시 돌리지 않도록 늦춥니다. */
export function useDebouncedValue<T>(value: T, delayMs = 200): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
