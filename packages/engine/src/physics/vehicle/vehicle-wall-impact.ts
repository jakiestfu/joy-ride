import { dot, minus, v, type Simulation } from '../../vehicle/simulation';
import type { CollisionImpact } from '../../game/scene-geometry';
import type { VehicleDamage } from './vehicle-damage';
import type { MaskShape } from './vehicle-mask';

/** Shared vehicle response after DOM or canvas geometry has measured a wall contact. */
export function applyVehicleWallImpact(
  sim: Simulation,
  damage: VehicleDamage | undefined,
  shape: MaskShape,
  impact: CollisionImpact,
  damageObject: () => void,
): boolean {
  if (!(impact.speedMps > 0.8)) return false;
  const scale = impact.pixelsPerMeter;
  const localPoint = minus(impact.point, shape.center);
  sim.car.takeImpact(
    impact.speedMps,
    v(dot(localPoint, shape.forward) / scale, dot(localPoint, shape.side) / scale),
  );
  damage?.hit(impact.point, impact.normal, shape, impact.speedMps, scale);
  damageObject();
  return true;
}
