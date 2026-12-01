import type { Vec2 } from '../../vehicle/simulation';

export type CollisionRect = { x: number; y: number; width: number; height: number };

/** First contact of a moving circular projectile with a rectangle. */
export function sweepCircleRect(
  from: Vec2,
  to: Vec2,
  radius: number,
  rect: CollisionRect,
): number | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  let enter = 0;
  let exit = 1;
  for (const axis of ['x', 'y'] as const) {
    const delta = to[axis] - from[axis];
    const min = rect[axis] - radius;
    const max = min + (axis === 'x' ? rect.width : rect.height) + radius * 2;
    if (Math.abs(delta) < 1e-8) {
      if (from[axis] < min || from[axis] > max) return null;
      continue;
    }
    const first = (min - from[axis]) / delta;
    const last = (max - from[axis]) / delta;
    enter = Math.max(enter, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    if (enter > exit) return null;
  }
  return enter <= 1 && exit >= 0 ? enter : null;
}
