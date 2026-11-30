import { cross, dot, minus, plus, times, v, type Vec2 } from '../../vehicle/simulation';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import type { Renderer } from '../../rendering/renderer';
import type { CollisionImpact } from '../../game/scene-geometry';
import type { AlphaMask, MaskShape, VehicleMask } from './vehicle-mask';
import {
  maskContainsPoint,
  maskDocumentBounds,
  maskSupportPoint,
  maskSurfaceNormal,
} from './vehicle-mask';
import { sweepCircleRect } from '../collision/rocket-collision';

type ContactVehicle = { entity: VehicleEntity; mask: VehicleMask; shape: MaskShape };
type Contact = { normal: Vec2; depth: number };

const edgeSamples = new WeakMap<AlphaMask, Vec2[]>();

/** Cache the painted perimeter in normalized mask coordinates. */
function perimeter(mask: AlphaMask): Vec2[] {
  const cached = edgeSamples.get(mask);
  if (cached) return cached;
  const points: Vec2[] = [];
  const { columns, rows, solid } = mask;
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const index = row * columns + column;
      if (!solid[index]) continue;
      if (
        column === 0 ||
        column === columns - 1 ||
        row === 0 ||
        row === rows - 1 ||
        !solid[index - 1] ||
        !solid[index + 1] ||
        !solid[index - columns] ||
        !solid[index + columns]
      )
        points.push(v((2 * (column + 0.5)) / columns - 1, (2 * (row + 0.5)) / rows - 1));
    }
  edgeSamples.set(mask, points);
  return points;
}

function paintedOverlap(a: ContactVehicle, b: ContactVehicle): boolean {
  for (const [source, target] of [
    [a, b],
    [b, a],
  ]) {
    const shape = source.shape;
    for (const point of perimeter(source.mask.alpha)) {
      const documentPoint = plus(
        shape.center,
        plus(
          times(shape.forward, point.x * shape.halfLength),
          times(shape.side, point.y * shape.halfWidth),
        ),
      );
      if (maskContainsPoint(target.mask.alpha, target.shape, documentPoint)) return true;
    }
  }
  return false;
}

/** Minimum translation axis for two rotated car bounds, normal directed from B to A. */
function overlap(a: MaskShape, b: MaskShape): Contact | null {
  const offset = minus(a.center, b.center);
  let depth = Infinity;
  let normal = v(1);
  for (const axis of [a.forward, a.side, b.forward, b.side]) {
    const aRadius =
      a.halfLength * Math.abs(dot(axis, a.forward)) + a.halfWidth * Math.abs(dot(axis, a.side));
    const bRadius =
      b.halfLength * Math.abs(dot(axis, b.forward)) + b.halfWidth * Math.abs(dot(axis, b.side));
    const signedDistance = dot(offset, axis);
    const penetration = aRadius + bRadius - Math.abs(signedDistance);
    if (penetration <= 0) return null;
    if (penetration < depth) {
      depth = penetration;
      normal = times(axis, signedDistance < 0 ? -1 : 1);
    }
  }
  return { normal, depth };
}

function shapeFor(entity: VehicleEntity, renderer: Renderer, mask: VehicleMask): MaskShape {
  const { sim } = entity;
  const scale = renderer.documentScale();
  const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
  return {
    center: plus(renderer.documentPoint(sim.body.position), renderer.carVisualOffset(sim)),
    forward,
    side: v(-forward.y, forward.x),
    halfLength: (mask.lengthM * scale) / 2,
    halfWidth: (mask.widthM * scale) / 2,
  };
}

/** First painted-body contact along a projectile sweep, in document pixels. */
export function projectileVehicleHit(
  entity: VehicleEntity,
  renderer: Renderer,
  mask: VehicleMask,
  from: Vec2,
  to: Vec2,
  radius: number,
): Vec2 | null {
  if (entity.sim.mode !== 'car' || entity.sim.car.explodedAt !== null || entity.isGhost)
    return null;
  const shape = shapeFor(entity, renderer, mask);
  const entry = sweepCircleRect(from, to, radius, maskDocumentBounds(mask.alpha, shape));
  if (entry === null) return null;
  const delta = minus(to, from);
  const steps = Math.min(
    256,
    Math.max(1, Math.ceil(Math.hypot(delta.x, delta.y) / Math.max(2, radius))),
  );
  const first = Math.max(0, Math.floor(entry * steps) - 1);
  const offsets =
    radius > 0 ? [v(), v(radius, 0), v(-radius, 0), v(0, radius), v(0, -radius)] : [v()];
  for (let index = first; index <= steps; index++) {
    const point = plus(from, times(delta, index / steps));
    if (offsets.some((offset) => maskContainsPoint(mask.alpha, shape, plus(point, offset))))
      return point;
  }
  return null;
}

/** Resolve every unordered pair once. The world owns this, independent of control source. */
export function resolveVehicleContacts(
  vehicles: readonly VehicleEntity[],
  renderer: Renderer,
  maskFor: (vehicle: VehicleEntity) => VehicleMask,
  onImpact?: (impact: CollisionImpact) => void,
): void {
  if (vehicles.length < 2) return;
  const scale = renderer.documentScale();
  const active = vehicles
    .filter(
      (entity) =>
        entity.sim.mode === 'car' && entity.sim.car.explodedAt === null && !entity.isGhost,
    )
    .map((entity) => {
      const mask = maskFor(entity);
      return { entity, mask, shape: shapeFor(entity, renderer, mask) };
    });
  for (let i = 0; i < active.length; i++)
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      const contact = overlap(a.shape, b.shape);
      if (!contact || !paintedOverlap(a, b)) continue;

      const normal = contact.normal;
      const normalWorld = v(normal.x, -normal.y);
      const aPoint = maskSupportPoint(a.mask.alpha, a.shape, times(normal, -1));
      const bPoint = maskSupportPoint(b.mask.alpha, b.shape, normal);
      const point = times(plus(aPoint, bPoint), 0.5);
      const worldPoint = renderer.worldFromDocument(point);
      const aBody = a.entity.sim.body;
      const bBody = b.entity.sim.body;
      const aImpactShape = a.shape;
      const bImpactShape = b.shape;
      const aArm = minus(worldPoint, aBody.position);
      const bArm = minus(worldPoint, bBody.position);
      const approach = dot(
        minus(aBody.velocityAt(worldPoint), bBody.velocityAt(worldPoint)),
        normalWorld,
      );

      const inverseA = 1 / aBody.mass;
      const inverseB = 1 / bBody.mass;
      const split = inverseA + inverseB;
      const separation = (contact.depth + 0.5) / scale;
      aBody.position = plus(aBody.position, times(normalWorld, (separation * inverseA) / split));
      bBody.position = minus(bBody.position, times(normalWorld, (separation * inverseB) / split));
      a.shape = {
        ...a.shape,
        center: plus(a.shape.center, times(normal, ((contact.depth + 0.5) * inverseA) / split)),
      };
      b.shape = {
        ...b.shape,
        center: minus(b.shape.center, times(normal, ((contact.depth + 0.5) * inverseB) / split)),
      };

      if (approach >= 0) continue;
      const aNormalArm = cross(aArm, normalWorld);
      const bNormalArm = cross(bArm, normalWorld);
      const effectiveMass =
        split + aNormalArm ** 2 / aBody.inertia + bNormalArm ** 2 / bBody.inertia;
      const restitution = approach < -0.8 ? 0.24 : 0;
      const impulseSize = (-(1 + restitution) * approach) / effectiveMass;
      const impulse = times(normalWorld, impulseSize);
      aBody.impulse(impulse, worldPoint);
      bBody.impulse(times(impulse, -1), worldPoint);

      const tangent = v(-normalWorld.y, normalWorld.x);
      const relative = minus(aBody.velocityAt(worldPoint), bBody.velocityAt(worldPoint));
      const aTangentArm = cross(aArm, tangent);
      const bTangentArm = cross(bArm, tangent);
      const tangentMass =
        split + aTangentArm ** 2 / aBody.inertia + bTangentArm ** 2 / bBody.inertia;
      const frictionSize = Math.max(
        -impulseSize * 0.38,
        Math.min(impulseSize * 0.38, -dot(relative, tangent) / tangentMass),
      );
      const friction = times(tangent, frictionSize);
      aBody.impulse(friction, worldPoint);
      bBody.impulse(times(friction, -1), worldPoint);

      const speedMps = -approach;
      if (speedMps <= 0.8) continue;
      a.entity.sim.car.takeImpact(speedMps, aBody.local(worldPoint));
      b.entity.sim.car.takeImpact(speedMps, bBody.local(worldPoint));
      a.entity.damage.hit(point, normal, aImpactShape, speedMps, scale);
      b.entity.damage.hit(point, times(normal, -1), bImpactShape, speedMps, scale);
      onImpact?.({
        speedMps,
        point,
        velocity: times(minus(aBody.velocity, bBody.velocity), scale),
        normal,
        carNormal: maskSurfaceNormal(a.mask.alpha, aImpactShape, aPoint),
        pixelsPerMeter: scale,
      });
    }
}
