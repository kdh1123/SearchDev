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
