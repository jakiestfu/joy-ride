import type { BrowserSessionHandle, PlayerEntryOptions } from '@joy-ride/browser';

type TargetPoint = { x: number; y: number };

export function arrivalTargetPoint(
  target: Element,
  stopAt: PlayerEntryOptions['stopAt'],
): TargetPoint | null {
  if (!target.isConnected) return null;
  const box = target.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  return {
    x: box.left + window.scrollX + box.width * (stopAt?.x ?? 0.5),
    y: box.top + window.scrollY + box.height * (stopAt?.y ?? 0.5),
  };
}

/** Keep a finished, untouched entrance aligned with a marker as layout changes. */
export function followInitialArrivalTarget(
  target: Element,
  stopAt: PlayerEntryOptions['stopAt'],
  initialPoint: TargetPoint,
  drive: Pick<BrowserSessionHandle, 'getPose' | 'parkAt'>,
  isStopped: () => boolean,
): () => void {
  let previous = initialPoint;
  let frame = 0;
  let cancelled = false;
  const tick = () => {
    if (cancelled || isStopped()) return;
    const point = arrivalTargetPoint(target, stopAt);
    if (!point) return;
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
      const pose = drive.getPose();
      if (pose && drive.parkAt({ xPx: pose.xPx + dx, yPx: pose.yPx + dy, angleRad: pose.angleRad }))
        previous = point;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
  };
}

/** Without a marker, enter toward the viewport center from one random direction. */
export function defaultInitialArrival(
  viewport: Pick<Window, 'innerWidth' | 'innerHeight' | 'scrollX' | 'scrollY'>,
  random: () => number = Math.random,
): PlayerEntryOptions {
  return {
    target: {
      xPx: viewport.scrollX + viewport.innerWidth / 2,
      yPx: viewport.scrollY + viewport.innerHeight / 2,
    },
    approach: {
      angleRad: random() * Math.PI * 2,
      distancePx: Math.min(
        185,
        Math.max(80, Math.min(viewport.innerWidth, viewport.innerHeight) * 0.4),
      ),
      fadeFraction: 0.5,
    },
    handbrake: { steer: 0.04 },
  };
}

/** Count the entrance delay from mount, even when layout settles later. */
export function waitForInitialArrivalDelay(
  delayMs: number,
  mountedAt: number,
  signal: AbortSignal,
): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  const remaining = Math.max(0, mountedAt + delayMs - performance.now());
  if (remaining === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (ready: boolean) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      resolve(ready);
    };
    const abort = () => finish(false);
    const timeout = setTimeout(() => finish(true), remaining);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Give late layout a brief chance to settle without leaving a hidden ride indefinitely. */
export async function waitForInitialArrivalTarget(
  target: Element,
  isCancelled: () => boolean,
): Promise<boolean> {
  const deadline = performance.now() + 2000;
  let previous: DOMRect | null = null;
  while (!isCancelled()) {
    const rect = target.getBoundingClientRect();
    const visible =
      target.isConnected &&
      rect.width > 0 &&
      rect.height > 0 &&
      rect.left >= 0 &&
      rect.top >= 0 &&
      rect.right <= window.innerWidth &&
      rect.bottom <= window.innerHeight &&
      getComputedStyle(target).visibility !== 'hidden';
    if (
      visible &&
      previous &&
      Math.abs(rect.x - previous.x) < 2 &&
      Math.abs(rect.y - previous.y) < 2 &&
      Math.abs(rect.width - previous.width) < 2 &&
      Math.abs(rect.height - previous.height) < 2
    )
      return true;
    previous = visible ? rect : null;
    if (performance.now() >= deadline) return false;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  return false;
}
