import {
  dot,
  magnitude,
  minus,
  times,
  v,
  type Simulation,
  type Vec2,
} from '../../../vehicle/simulation';
import type { CollisionImpact } from '../../../game/scene-geometry';
import type { Rect } from '../../artwork/artwork-types';
import { combustibleConfig } from '../../combustion/combustible';
import type { VehicleDamage } from '../../vehicle/vehicle-damage';
import {
  maskContactPoint,
  maskDocumentBounds,
  maskOverlapsRect,
  maskSeparation,
  maskSupportPoint,
  maskSurfaceNormal,
  type VehicleMask,
} from '../../vehicle/vehicle-mask';
import { applyVehicleWallImpact } from '../../vehicle/vehicle-wall-impact';
import { carRectangleOverlap, type VehicleShape } from '../artwork/vehicle-artwork-contact';
import { CombustibleObject } from '../combustion/combustible-object';

type Wall = { element: Element; rect: Rect };

type WallContactInput = {
  sim: Simulation;
  damage: VehicleDamage;
  shape: VehicleShape;
  mask: VehicleMask;
  scale: number;
  viewport?: { scroll: Vec2; width: number; height: number };
  walls: readonly Wall[];
  combustibles: ReadonlyMap<Element, CombustibleObject>;
  onImpact?: (impact: CollisionImpact) => void;
  onScrape?: (impact: CollisionImpact) => void;
  damageCombustible: (object: CombustibleObject, damage: number) => void;
};

/** Resolve viewport bounds before world walls, preserving first-pass impact events. */
export function resolveVehicleWallContacts(input: WallContactInput) {
  const {
    sim,
    damage,
    shape,
    mask,
    scale,
    viewport,
    walls,
    combustibles,
    onImpact,
    onScrape,
    damageCombustible,
  } = input;
  if (viewport) {
    const allowed = {
      left: viewport.scroll.x + 3,
      top: viewport.scroll.y + 3,
      right: viewport.scroll.x + viewport.width - 3,
      bottom: viewport.scroll.y + viewport.height - 3,
    };
    const visible = maskDocumentBounds(mask.alpha, shape);
    const corrections = [
      v(visible.x < allowed.left ? allowed.left - visible.x : 0, 0),
      v(
        visible.x + visible.width > allowed.right ? allowed.right - visible.x - visible.width : 0,
        0,
      ),
      v(0, visible.y < allowed.top ? allowed.top - visible.y : 0),
      v(
        0,
        visible.y + visible.height > allowed.bottom
          ? allowed.bottom - visible.y - visible.height
          : 0,
      ),
    ];
    for (const move of corrections) {
      if (!move.x && !move.y) continue;
      sim.body.position.x += move.x / scale;
      sim.body.position.y -= move.y / scale;
      shape.center = { x: shape.center.x + move.x, y: shape.center.y + move.y };
      const normal = times(move, 1 / magnitude(move));
      const velocity = v(sim.body.velocity.x * scale, -sim.body.velocity.y * scale);
      const approach = dot(velocity, normal);
      if (approach < 0) {
        if (approach < -scale * 0.8) {
          const point = maskSupportPoint(mask.alpha, shape, times(normal, -1));
          const speedMps = -approach / scale;
          sim.car.takeImpact(
            speedMps,
            v(
              dot(minus(point, shape.center), shape.forward) / scale,
              dot(minus(point, shape.center), shape.side) / scale,
            ),
          );
          damage.hit(point, normal, shape, speedMps, scale);
          onImpact?.({
            speedMps,
            velocity,
            normal,
            point,
            carNormal: maskSurfaceNormal(mask.alpha, shape, point),
            pixelsPerMeter: scale,
          });
        }
        sim.body.velocity.x -= (approach * normal.x) / scale;
        sim.body.velocity.y += (approach * normal.y) / scale;
        sim.body.spin *= 0.85;
      }
    }
  }

  for (let pass = 0; pass < 3; pass++) {
    let corrected = false;
    for (const wall of walls) {
      if (wall instanceof CombustibleObject && wall.explodedAt !== null) continue;
      const broadMove = carRectangleOverlap(shape, wall.rect);
      if (!broadMove || !maskOverlapsRect(mask.alpha, shape, wall.rect)) continue;
      const normal = times(broadMove, 1 / magnitude(broadMove));
      const point = maskContactPoint(mask.alpha, shape, wall.rect);
      const carNormal = maskSurfaceNormal(mask.alpha, shape, point);
      const contactShape = { ...shape };
      const distance = maskSeparation(
        mask.alpha,
        shape,
        wall.rect,
        normal,
        magnitude(broadMove) + 2,
      );
      const move = times(normal, distance);
      sim.body.position.x += move.x / scale;
      sim.body.position.y -= move.y / scale;
      shape.center = { x: shape.center.x + move.x, y: shape.center.y + move.y };
      const velocity = v(sim.body.velocity.x * scale, -sim.body.velocity.y * scale);
      const approach = dot(velocity, normal);
      const tangentSpeed = magnitude(minus(velocity, times(normal, approach)));
      if (approach < 0) {
        if (pass === 0) {
          const speedMps = -approach / scale;
          const combustible = combustibles.get(wall.element);
          const impact = {
            speedMps,
            velocity,
            normal,
            point,
            carNormal,
            wall: wall.rect,
            element: wall.element,
            pixelsPerMeter: scale,
          };
          if (
            applyVehicleWallImpact(sim, damage, contactShape, impact, () => {
              if (combustible)
                damageCombustible(combustible, speedMps * combustibleConfig.impactDamagePerMps);
            })
          )
            onImpact?.(impact);
        }
        sim.body.velocity.x -= (approach * normal.x) / scale;
        sim.body.velocity.y += (approach * normal.y) / scale;
        sim.body.spin *= 0.85;
      }
      if (
        pass === 0 &&
        approach >= -scale * 0.8 &&
        approach <= scale * 0.1 &&
        tangentSpeed > scale * 2.2
      )
        onScrape?.({
          speedMps: Math.max(0, -approach / scale),
          velocity,
          normal,
          point,
          carNormal,
          wall: wall.rect,
          pixelsPerMeter: scale,
        });
      corrected = true;
    }
    if (!corrected) break;
  }
}
