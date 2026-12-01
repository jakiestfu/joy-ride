import type { Vec2 } from '../vehicle/simulation';

export function clampVolume(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
}

/** Full at viewport center, silent one viewport width/height away. */
export function vehicleProximity(
  point: Vec2,
  viewport: { width: number; height: number },
  interacting: boolean,
): number {
  if (interacting) return 1;
  const dx = (point.x - viewport.width / 2) / Math.max(1, viewport.width);
  const dy = (point.y - viewport.height / 2) / Math.max(1, viewport.height);
  return clampVolume(1 - Math.hypot(dx, dy));
}

/** DOM collision positions include page scroll and the virtual canvas offset. */
export function documentProximity(
  point: Vec2,
  sceneScroll: Vec2,
  viewport: { width: number; height: number },
): number {
  return vehicleProximity(
    { x: point.x - sceneScroll.x, y: point.y - sceneScroll.y },
    viewport,
    false,
  );
}
