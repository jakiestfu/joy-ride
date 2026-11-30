import type { Vec2 } from '../../vehicle/simulation';

export type SprayDrop = Vec2 & { radius: number; angularity: number; opacity: number };
/** A broad size spectrum: distant directional mist, occasional near heavy impacts.
 * Coordinates remain in the liquid field; a seeded random can be supplied in tests.
 */
export function liquidSpray(
  point: Vec2,
  direction: Vec2,
  radius: number,
  count: number,
  energy: number,
  thickness: number,
  random = Math.random,
): SprayDrop[] {
  const length = Math.hypot(direction.x, direction.y) || 1;
  const axis = { x: direction.x / length, y: direction.y / length };
  const side = { x: -axis.y, y: axis.x };
  const impulse = Math.max(0.4, Math.min(2, energy));
  const drops: SprayDrop[] = [];
  for (let i = 0; i < count; i++) {
    const fine = random() < 0.985 - thickness * 0.045;
    const reach =
      (fine ? 1 + Math.pow(random(), 0.65) * (12 + impulse * 15) : 0.8 + random() * 7) *
      (1 - thickness * 0.38);
    const lateral = (random() + random() - 1) * reach * (0.1 + random() * 0.32);
    const r = fine
      ? 0.025 + Math.pow(random(), 2.8) * radius * 0.14
      : radius * (0.16 + Math.pow(random(), 2) * (0.2 + thickness * 0.35));
    drops.push({
      x: point.x + radius * (axis.x * reach + side.x * lateral),
      y: point.y + radius * (axis.y * reach + side.y * lateral),
      radius: r,
      angularity: fine ? impulse * (0.25 + random() * 0.75) : impulse * random(),
      opacity: fine ? 0.28 + random() * 0.62 : 0.85 + random() * 0.15,
    });
  }
  return drops;
}
