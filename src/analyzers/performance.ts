export interface PerformanceSnapshot {
  ttfb?: number;
  domContentLoaded?: number;
  load?: number;
  fcp?: number;
  lcp?: number;
  cls?: number;
  inp?: number;
}

interface LayoutShiftEntry extends PerformanceEntry {
  value: number;
  hadRecentInput: boolean;
}
interface EventTimingEntry extends PerformanceEntry {
  duration: number;
  interactionId: number;
}

export function capturePerformance(): PerformanceSnapshot {
  const navigation = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
  const shifts = performance.getEntriesByType('layout-shift') as LayoutShiftEntry[];
  const events = performance.getEntriesByType('event') as EventTimingEntry[];
  const interactions = events
    .filter((entry) => entry.interactionId > 0)
    .map((entry) => entry.duration);
  return {
    ttfb: navigation?.responseStart,
    domContentLoaded: navigation ? navigation.domContentLoadedEventEnd : undefined,
    load: navigation ? navigation.loadEventEnd : undefined,
    fcp: fcp?.startTime,
    lcp: lcpEntries.at(-1)?.startTime,
    cls: shifts
      .filter((entry) => !entry.hadRecentInput)
      .reduce((sum, entry) => sum + entry.value, 0),
    inp: interactions.length ? Math.max(...interactions) : undefined,
  };
}

export function createWebVitalsTracker(
  onSnapshot: (snapshot: PerformanceSnapshot, final: boolean) => void,
): () => void {
  let lcp: number | undefined;
  let cls = 0;
  let inp: number | undefined;
  const observers: PerformanceObserver[] = [];
  const observe = (type: string, callback: (entries: PerformanceEntryList) => void): void => {
    try {
      const observer = new PerformanceObserver((list) => callback(list.getEntries()));
      observer.observe({ type, buffered: true });
      observers.push(observer);
    } catch {
      // 일부 Chrome 버전은 특정 성능 항목을 제공하지 않습니다.
    }
  };
  observe('largest-contentful-paint', (entries) => {
    lcp = entries.at(-1)?.startTime ?? lcp;
  });
  observe('layout-shift', (entries) => {
    for (const entry of entries as LayoutShiftEntry[])
      if (!entry.hadRecentInput) cls += entry.value;
  });
  observe('event', (entries) => {
    for (const entry of entries as EventTimingEntry[])
      if (entry.interactionId > 0) inp = Math.max(inp ?? 0, entry.duration);
  });
  const emit = (final: boolean): void => {
    const initial = capturePerformance();
    onSnapshot({ ...initial, lcp: lcp ?? initial.lcp, cls, inp: inp ?? initial.inp }, final);
  };
  const timer = window.setInterval(() => emit(false), 2_000);
  const visibility = (): void => {
    if (document.visibilityState === 'hidden') emit(true);
  };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', () => emit(true), { once: true });
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', visibility);
    observers.forEach((observer) => observer.disconnect());
  };
}
