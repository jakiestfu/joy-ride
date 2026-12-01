import type { Vec2 } from '../../vehicle/simulation';
import type { AlphaMask, VehicleMask } from '../../physics/vehicle/vehicle-mask';
import { convexContact } from '../../physics/collision/convex-contact';
import { stopZoneContains, type StopZoneBox } from '../../physics/zones/stop-zones';

export type PickupVehicleGeometry = {
  position: Vec2;
  angle: number;
  lengthPx: number;
  widthPx: number;
  speedMps: number;
  velocityMps?: Vec2;
  /** Angular velocity in viewport radians/second. */
  angularVelocity?: number;
  pixelsPerMeter?: number;
  mask?: VehicleMask;
};
export type PickupPreviousPose = { position: Vec2; angle: number; target?: Vec2 };
type Segment = readonly [Vec2, Vec2];
const boundaries = new WeakMap<AlphaMask, Segment[]>();
const rectangle: Segment[] = [
  [
    { x: -0.5, y: -0.5 },
    { x: 0.5, y: -0.5 },
  ],
  [
    { x: 0.5, y: -0.5 },
    { x: 0.5, y: 0.5 },
  ],
  [
    { x: 0.5, y: 0.5 },
    { x: -0.5, y: 0.5 },
  ],
  [
    { x: -0.5, y: 0.5 },
    { x: -0.5, y: -0.5 },
  ],
];
function boundary(mask?: AlphaMask): readonly Segment[] {
  if (!mask) return rectangle;
  const cached = boundaries.get(mask);
  if (cached) return cached;
  const edges: Segment[] = [];
  const { columns, rows, solid } = mask;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      if (!solid[y * columns + x]) continue;
      const left = x / columns - 0.5,
        right = (x + 1) / columns - 0.5;
      const top = y / rows - 0.5,
        bottom = (y + 1) / rows - 0.5;
      if (!x || !solid[y * columns + x - 1])
        edges.push([
          { x: left, y: top },
          { x: left, y: bottom },
        ]);
      if (x === columns - 1 || !solid[y * columns + x + 1])
        edges.push([
          { x: right, y: top },
          { x: right, y: bottom },
        ]);
      if (!y || !solid[(y - 1) * columns + x])
        edges.push([
          { x: left, y: top },
          { x: right, y: top },
        ]);
      if (y === rows - 1 || !solid[(y + 1) * columns + x])
        edges.push([
          { x: left, y: bottom },
          { x: right, y: bottom },
        ]);
    }
  boundaries.set(mask, edges);
  return edges;
}
function closest(point: Vec2, [a, b]: Segment): Vec2 {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / Math.max(1e-12, dx * dx + dy * dy)),
  );
  return { x: a.x + dx * t, y: a.y + dy * t };
}
const cross = (a: Vec2, b: Vec2) => a.x * b.y - a.y * b.x;
function intersection([a, b]: Segment, [c, d]: Segment): Vec2 | null {
  const r = { x: b.x - a.x, y: b.y - a.y },
    s = { x: d.x - c.x, y: d.y - c.y };
  const denominator = cross(r, s);
  if (Math.abs(denominator) < 1e-10) return null;
  const delta = { x: c.x - a.x, y: c.y - a.y };
  const t = cross(delta, s) / denominator,
    u = cross(delta, r) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, y: a.y + r.y * t } : null;
}
const corners = (box: StopZoneBox) => [
  { x: box.center.x - box.halfX.x - box.halfY.x, y: box.center.y - box.halfX.y - box.halfY.y },
  { x: box.center.x + box.halfX.x - box.halfY.x, y: box.center.y + box.halfX.y - box.halfY.y },
  { x: box.center.x + box.halfX.x + box.halfY.x, y: box.center.y + box.halfX.y + box.halfY.y },
  { x: box.center.x - box.halfX.x + box.halfY.x, y: box.center.y - box.halfX.y + box.halfY.y },
];

/** A single swept silhouette/contact-velocity calculation for every pickup and vehicle pose. */
export function pickupContact(
  vehicle: PickupVehicleGeometry,
  target: StopZoneBox,
  previous: PickupPreviousPose | undefined,
  seconds: number,
) {
  const scale = vehicle.pixelsPerMeter ?? 1;
  const length = vehicle.mask ? vehicle.mask.lengthM * scale : vehicle.lengthPx;
  const width = vehicle.mask ? vehicle.mask.widthM * scale : vehicle.widthPx;
  const start = previous ?? {
    position: vehicle.position,
    angle: vehicle.angle,
    target: target.center,
  };
  const turn = Math.atan2(
    Math.sin(vehicle.angle - start.angle),
    Math.cos(vehicle.angle - start.angle),
  );
  const targetStart = start.target ?? target.center;
  // Circumscribed broad phase includes all swept rotations and moving targets.
  const relativeStart = {
    x: start.position.x - targetStart.x,
    y: start.position.y - targetStart.y,
  };
  const relativeEnd = {
    x: vehicle.position.x - target.center.x,
    y: vehicle.position.y - target.center.y,
  };
  const nearest = closest({ x: 0, y: 0 }, [relativeStart, relativeEnd]);
  const radius =
    Math.hypot(length, width) * 0.5 +
    Math.hypot(target.halfX.x, target.halfX.y) +
    Math.hypot(target.halfY.x, target.halfY.y);
  if (Math.hypot(nearest.x, nearest.y) > radius) return { inside: false, contact: null };
  const edges = boundary(vehicle.mask?.alpha);
  function sample(t: number): { point: Vec2; center: Vec2; angle: number } | null {
    const center = {
      x: start.position.x + (vehicle.position.x - start.position.x) * t,
      y: start.position.y + (vehicle.position.y - start.position.y) * t,
    };
    const angle = start.angle + turn * t,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const world = (p: Vec2) => ({
      x: center.x + c * p.x * length - s * p.y * width,
      y: center.y + s * p.x * length + c * p.y * width,
    });
    const targetStart = start.target ?? target.center;
    const box = {
      ...target,
      center: {
        x: targetStart.x + (target.center.x - targetStart.x) * t,
        y: targetStart.y + (target.center.y - targetStart.y) * t,
      },
    };
    const polygon = corners(box);
    const hull = [
      world({ x: -0.5, y: -0.5 }),
      world({ x: 0.5, y: -0.5 }),
      world({ x: 0.5, y: 0.5 }),
      world({ x: -0.5, y: 0.5 }),
    ];
    if (!convexContact(hull, polygon)) return null;
    let point: Vec2 | null = null,
      distance = Infinity;
    const offer = (candidate: Vec2) => {
      const d = (candidate.x - box.center.x) ** 2 + (candidate.y - box.center.y) ** 2;
      if (d < distance) {
        point = candidate;
        distance = d;
      }
    };
    for (const edge of edges) {
      const segment: Segment = [world(edge[0]), world(edge[1])];
      if (stopZoneContains(box, segment[0])) offer(segment[0]);
      if (stopZoneContains(box, segment[1])) offer(segment[1]);
      const near = closest(box.center, segment);
      if (stopZoneContains(box, near)) offer(near);
      for (let i = 0; i < 4; i++) {
        const hit = intersection(segment, [polygon[i], polygon[(i + 1) % 4]]);
        if (hit) offer(hit);
      }
    }
    if (!point) {
      // Containment is the same geometric query, including a pickup created over the body.
      const dx = box.center.x - center.x,
        dy = box.center.y - center.y;
      const x = (c * dx + s * dy) / length + 0.5,
        y = (-s * dx + c * dy) / width + 0.5;
      if (x >= 0 && x < 1 && y >= 0 && y < 1) {
        const mask = vehicle.mask?.alpha;
        if (
          !mask ||
          mask.solid[Math.floor(y * mask.rows) * mask.columns + Math.floor(x * mask.columns)]
        )
          point = box.center;
      }
    }
    return point ? { point, center, angle } : null;
  }
  const current = sample(1);
  const travel = { x: relativeEnd.x - relativeStart.x, y: relativeEnd.y - relativeStart.y };
  const travelSquared = travel.x * travel.x + travel.y * travel.y;
  let first = 0,
    last = 1;
  if (travelSquared > 1e-12) {
    // Restrict refinement to the circumscribed contact interval, so even a very
    // long path cannot step over a small pickup between a fixed sample budget.
    const projection = relativeStart.x * travel.x + relativeStart.y * travel.y;
    const discriminant = Math.max(
      0,
      projection * projection -
        travelSquared *
          (relativeStart.x * relativeStart.x + relativeStart.y * relativeStart.y - radius * radius),
    );
    const root = Math.sqrt(discriminant);
    first = Math.max(0, (-projection - root) / travelSquared);
    last = Math.min(1, (-projection + root) / travelSquared);
  }
  const interval = last - first;
  const distance =
    (Math.sqrt(travelSquared) + Math.hypot(length, width) * Math.abs(turn) * 0.5) * interval;
  const resolution = Math.max(
    1,
    Math.min(
      width,
      Math.hypot(target.halfX.x, target.halfX.y) * 2,
      Math.hypot(target.halfY.x, target.halfY.y) * 2,
    ) / 4,
  );
  const steps = Math.min(64, Math.max(1, Math.ceil(distance / resolution)));
  let hit = sample(first),
    fraction = first;
  for (let i = 1; !hit && i <= steps; i++) {
    const at = first + (interval * i) / steps;
    const candidate = at === 1 ? current : sample(at);
    if (!candidate) continue;
    let low = first + (interval * (i - 1)) / steps,
      high = at;
    hit = candidate;
    for (let j = 0; j < 7; j++) {
      const middle = (low + high) / 2,
        contact = sample(middle);
      if (contact) {
        high = middle;
        hit = contact;
      } else low = middle;
    }
    fraction = high;
  }
  if (!hit) return { inside: false, contact: null };
  const arm = { x: (hit.point.x - hit.center.x) / scale, y: (hit.point.y - hit.center.y) / scale };
  const movement = {
    x: vehicle.position.x - start.position.x,
    y: vehicle.position.y - start.position.y,
  };
  const motion = Math.hypot(movement.x, movement.y);
  const velocity =
    vehicle.velocityMps ??
    (motion > 1e-6
      ? { x: (movement.x / motion) * vehicle.speedMps, y: (movement.y / motion) * vehicle.speedMps }
      : {
          x: Math.cos(vehicle.angle) * vehicle.speedMps,
          y: Math.sin(vehicle.angle) * vehicle.speedMps,
        });
  const omega = vehicle.angularVelocity ?? (seconds > 0 ? turn / seconds : 0);
  const targetVelocity =
    seconds > 0
      ? {
          x: (target.center.x - targetStart.x) / (seconds * scale),
          y: (target.center.y - targetStart.y) / (seconds * scale),
        }
      : { x: 0, y: 0 };
  const relative = {
    x: targetVelocity.x - velocity.x + omega * arm.y,
    y: targetVelocity.y - velocity.y - omega * arm.x,
  };
  const c = Math.cos(hit.angle),
    s = Math.sin(hit.angle);
  return {
    inside: current !== null,
    contact: {
      fraction,
      origin: {
        x: Math.max(-0.5, Math.min(0.5, ((c * arm.x + s * arm.y) * scale) / length)),
        y: Math.max(-0.5, Math.min(0.5, ((s * arm.x - c * arm.y) * scale) / width)),
      },
      angle: Math.atan2(s * relative.x - c * relative.y, c * relative.x + s * relative.y),
      velocity: Math.hypot(relative.x, relative.y),
    },
  };
}
