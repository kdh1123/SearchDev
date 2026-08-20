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

/** 아직 발생하지 않은 이벤트의 타이밍은 0으로 보고되므로, 측정값으로 오해하지 않도록 비웁니다. */
function measured(value: number | undefined): number | undefined {
  return typeof value === 'number' && value > 0 ? value : undefined;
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
    ttfb: measured(navigation?.responseStart),
    domContentLoaded: measured(navigation?.domContentLoadedEventEnd),
    load: measured(navigation?.loadEventEnd),
    fcp: measured(fcp?.startTime),
    lcp: measured(lcpEntries.at(-1)?.startTime),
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
  // 화면이 보이지 않을 때는 측정값이 갱신되지 않으므로 불필요한 메시지를 보내지 않습니다.
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') emit(false);
  }, 2_000);
  const visibility = (): void => {
    if (document.visibilityState === 'hidden') emit(true);
  };
  const pagehide = (): void => emit(true);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', pagehide, { once: true });
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', pagehide);
    observers.forEach((observer) => observer.disconnect());
  };
}
