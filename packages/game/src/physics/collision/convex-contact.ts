import type { Vec2 } from '../../vehicle/simulation';

/** Convex SAT, including containment. Normal moves A out of B. */
export function convexContact(
  a: readonly Vec2[],
  b: readonly Vec2[],
): { normal: Vec2; depth: number } | null {
  let depth = Infinity,
    normal = { x: 1, y: 0 };
  for (const vertices of [a, b])
    for (let i = 0; i < vertices.length; i++) {
      const p = vertices[i],
        q = vertices[(i + 1) % vertices.length];
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 1e-9) continue;
      const axis = { x: -(q.y - p.y) / length, y: (q.x - p.x) / length };
      const av = a.map((v) => v.x * axis.x + v.y * axis.y),
        bv = b.map((v) => v.x * axis.x + v.y * axis.y);
      const amin = Math.min(...av),
        amax = Math.max(...av),
        bmin = Math.min(...bv),
        bmax = Math.max(...bv);
      if (amax <= bmin || bmax <= amin) return null;
      const negative = amax - bmin,
        positive = bmax - amin;
      const amount = Math.min(negative, positive);
      if (amount < depth) {
        depth = amount;
        normal = negative < positive ? { x: -axis.x, y: -axis.y } : axis;
      }
    }
  return Number.isFinite(depth) ? { normal, depth } : null;
}
/** Half-plane clipping gives a swept circular projectile a conservative convex hull. */
export function sweepConvex(
  from: Vec2,
  to: Vec2,
  radius: number,
  vertices: readonly Vec2[],
): number | null {
  const area = vertices.reduce((sum, p, i) => {
    const q = vertices[(i + 1) % vertices.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  let enter = 0,
    exit = 1;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % vertices.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    const nx = ((b.y - a.y) / len) * Math.sign(area),
      ny = (-(b.x - a.x) / len) * Math.sign(area);
    const distance = (from.x - a.x) * nx + (from.y - a.y) * ny - radius;
    const motion = (to.x - from.x) * nx + (to.y - from.y) * ny;
    if (Math.abs(motion) < 1e-9) {
      if (distance > 0) return null;
      continue;
    }
    const t = -distance / motion;
    if (motion < 0) enter = Math.max(enter, t);
    else exit = Math.min(exit, t);
    if (enter > exit) return null;
  }
  return enter <= 1 && exit >= 0 ? enter : null;
}
