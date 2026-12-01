/** Optional development timing probe: set window.__drivePerf = {} in DevTools. */
export function recordDriveTiming(label: string, started: number) {
  if (process.env.NODE_ENV === 'production' || typeof window === 'undefined') return;
  const target = window as typeof window & {
    __drivePerf?: Record<string, { count: number; ms: number; max: number }>;
  };
  if (!target.__drivePerf) return;
  const timing = (target.__drivePerf[label] ??= { count: 0, ms: 0, max: 0 });
  const elapsed = performance.now() - started;
  timing.count++;
  timing.ms += elapsed;
  timing.max = Math.max(timing.max, elapsed);
}

/** Optional benchmark counters for canvas work that timing alone cannot explain. */
export function recordDriveCount(label: string, amount = 1) {
  if (process.env.NODE_ENV === 'production' || typeof window === 'undefined') return;
  const target = window as typeof window & { __driveDrawCounts?: Record<string, number> };
  if (!target.__driveDrawCounts) return;
  target.__driveDrawCounts[label] = (target.__driveDrawCounts[label] ?? 0) + amount;
}
