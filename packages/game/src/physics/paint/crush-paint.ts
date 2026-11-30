import type { Vec2 } from '../../vehicle/simulation';
import { liquidColor, type LiquidColor, type LiquidColorInput } from '../liquid/liquid-config';
export type CrushPaintBurst = {
  center: Vec2;
  pixelsPerMetre: number;
  radiusM: number;
  amount: number;
  color: LiquidColor;
  age: number;
  duration: number;
  angle: number;
  drift: Vec2;
};
/** Compact footprint: the wet core's diameter is about 60% of the element's geometric size.
 * Pigment volume follows area; expansion is emitted over game time, never a full-size stamp. */
export function createCrushPaintBurst(
  rect: { x: number; y: number; width: number; height: number },
  pixelsPerMetre: number,
  pigment: LiquidColorInput,
  velocity: Vec2 = { x: 0, y: 0 },
): CrushPaintBurst {
  const scale = Math.max(1, pixelsPerMetre);
  const area = Math.max(0, rect.width * rect.height) / (scale * scale);
  const radiusM = Math.max(0.015, Math.min(3, Math.sqrt(area) * 0.3));
  const speed = Math.hypot(velocity.x, velocity.y);
  return {
    center: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    pixelsPerMetre: scale,
    radiusM,
    amount: Math.max(0.003, Math.min(24, area * 0.4)),
    color: liquidColor(pigment),
    age: 0,
    duration: 0.18 + Math.min(0.12, radiusM * 0.04),
    angle: speed > 0.01 ? Math.atan2(velocity.y, velocity.x) : rect.x * 0.17 + rect.y * 0.11,
    drift:
      speed > 0.01
        ? {
            x: (velocity.x / speed) * Math.min(speed, 3) * 0.12,
            y: (velocity.y / speed) * Math.min(speed, 3) * 0.12,
          }
        : { x: 0, y: 0 },
  };
}
const emitted = (t: number) => t * t * (3 - 2 * t);
export function advanceCrushPaintBurst(burst: CrushPaintBurst, seconds: number) {
  const from = Math.min(1, burst.age / burst.duration);
  burst.age = Math.min(burst.duration, burst.age + Math.max(0, seconds));
  const to = burst.age / burst.duration;
  if (to <= from) return [];
  const progress = (from + to) * 0.5;
  const radius = burst.radiusM * (0.14 + 0.86 * Math.sqrt(progress));
  const dose = burst.amount * (emitted(to) - emitted(from));
  const outward = (burst.radiusM / burst.duration) * (1 - progress) * 0.8;
  const c = Math.cos(burst.angle),
    s = Math.sin(burst.angle);
  return [
    [0, 0, 0.64, 1],
    [-0.53, 0.16, 0.13, 0.48],
    [0.42, -0.38, 0.1, 0.42],
    [0.27, 0.52, 0.13, 0.46],
  ].map(([x, y, weight, size]) => {
    const dx = x * c - y * s,
      dy = x * s + y * c;
    return {
      point: {
        x: burst.center.x + dx * radius * burst.pixelsPerMetre,
        y: burst.center.y + dy * radius * burst.pixelsPerMetre,
      },
      radiusM: radius * size,
      amount: dose * weight,
      color: burst.color,
      flowMps: { x: dx * outward + burst.drift.x, y: dy * outward + burst.drift.y },
    };
  });
}
