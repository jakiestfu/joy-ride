import type { Vec2 } from '../../vehicle/simulation';
import type { FluidWall } from '../fluid/fluid-config';

export const lightShadowSamples = 1024;
export type LightShadow = { range: number; distances: Float32Array };
const tau = Math.PI * 2;
const directions = Array.from({ length: lightShadowSamples }, (_, i) => ({
  x: Math.cos((i / lightShadowSamples) * tau),
  y: Math.sin((i / lightShadowSamples) * tau),
}));

function nearby(point: Vec2, range: number, walls: readonly FluidWall[]) {
  return walls.filter((wall) => {
    const dx = Math.max(wall.x - point.x, 0, point.x - wall.x - wall.width);
    const dy = Math.max(wall.y - point.y, 0, point.y - wall.y - wall.height);
    return wall.width > 0 && wall.height > 0 && dx * dx + dy * dy <= range * range;
  });
}

/** Exact slab intersection, including a lamp that has entered a solid wall. */
function wallDistance(point: Vec2, direction: Vec2, wall: FluidWall) {
  const parallelX = Math.abs(direction.x) < 1e-8;
  const parallelY = Math.abs(direction.y) < 1e-8;
  if (parallelX && (point.x < wall.x || point.x > wall.x + wall.width)) return Infinity;
  if (parallelY && (point.y < wall.y || point.y > wall.y + wall.height)) return Infinity;
  const x1 = parallelX ? -Infinity : (wall.x - point.x) / direction.x;
  const x2 = parallelX ? Infinity : (wall.x + wall.width - point.x) / direction.x;
  const y1 = parallelY ? -Infinity : (wall.y - point.y) / direction.y;
  const y2 = parallelY ? Infinity : (wall.y + wall.height - point.y) / direction.y;
  const near = Math.max(0, Math.min(x1, x2), Math.min(y1, y2));
  return near <= Math.min(Math.max(x1, x2), Math.max(y1, y2)) ? near : Infinity;
}

/** A small radial depth row, shared by every smoke/fire field for this lamp. */
export function lightShadow(
  point: Vec2,
  range: number,
  walls: readonly FluidWall[],
): LightShadow | undefined {
  const blockers = nearby(point, range, walls);
  if (!blockers.length) return;
  const distances = new Float32Array(lightShadowSamples);
  for (let i = 0; i < distances.length; i++) {
    let distance = range;
    for (const wall of blockers)
      distance = Math.min(distance, wallDistance(point, directions[i], wall));
    distances[i] = distance / range;
  }
  return { range, distances };
}

export function lightVisible(shadow: LightShadow, offset: Vec2) {
  const angle = ((Math.atan2(offset.y, offset.x) / tau + 1) % 1) * lightShadowSamples;
  const index = Math.floor(angle);
  const distance =
    Math.min(shadow.distances[index], shadow.distances[(index + 1) % lightShadowSamples]) *
    shadow.range;
  return Math.hypot(offset.x, offset.y) < distance;
}

/** Clip the light itself, so no opaque shadow decal can darken another lamp. */
export function clipLight(
  c: CanvasRenderingContext2D,
  point: Vec2,
  range: number,
  walls: readonly FluidWall[],
) {
  for (const wall of nearby(point, range, walls)) {
    if (
      point.x >= wall.x &&
      point.x <= wall.x + wall.width &&
      point.y >= wall.y &&
      point.y <= wall.y + wall.height
    ) {
      c.beginPath();
      c.clip();
      return;
    }
    const corners = [
      { x: wall.x, y: wall.y },
      { x: wall.x + wall.width, y: wall.y },
      { x: wall.x + wall.width, y: wall.y + wall.height },
      { x: wall.x, y: wall.y + wall.height },
    ];
    const extend = (p: Vec2) => {
      const scale = 1 + (range * 4) / Math.max(0.001, Math.hypot(p.x - point.x, p.y - point.y));
      return { x: point.x + (p.x - point.x) * scale, y: point.y + (p.y - point.y) * scale };
    };
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i],
        b = corners[(i + 1) % corners.length];
      // Only faces looking toward this light can start its shadow.
      if ((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x) >= 0) continue;
      const farA = extend(a),
        farB = extend(b);
      c.beginPath();
      c.rect(point.x - range, point.y - range, range * 2, range * 2);
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.lineTo(farB.x, farB.y);
      c.lineTo(farA.x, farA.y);
      c.closePath();
      c.clip('evenodd');
    }
  }
}
