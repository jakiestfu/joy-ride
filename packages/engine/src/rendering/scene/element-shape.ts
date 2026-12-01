import type { Vec2 } from '../../vehicle/simulation';

export type ElementCorner = { x: number; y: number };
export type ElementShape = {
  width: number;
  height: number;
  /** Clockwise from top left, in element-local CSS pixels. */
  corners: readonly [ElementCorner, ElementCorner, ElementCorner, ElementCorner];
};
export function elementShapeContains(shape: ElementShape, point: Vec2) {
  const { width: w, height: h, corners } = shape;
  if (point.x < 0 || point.y < 0 || point.x > w || point.y > h) return false;
  for (let i = 0; i < 4; i++) {
    const corner = corners[i];
    const x = i === 1 || i === 2 ? w - point.x : point.x;
    const y = i >= 2 ? h - point.y : point.y;
    if (
      corner.x > 0 &&
      corner.y > 0 &&
      x < corner.x &&
      y < corner.y &&
      ((x - corner.x) / corner.x) ** 2 + ((y - corner.y) / corner.y) ** 2 > 1
    )
      return false;
  }
  return true;
}
