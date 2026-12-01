import { clamp, magnitude, type Vec2 } from '../../vehicle/simulation';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import { tireSplatterDirection } from '../fluid/ground-liquids';
import { tireSmokeEmission } from '../marks/tire-smoke';
import type { WheelSample } from './vehicle-liquid-step';

type TireEmissionView = {
  zoom: number;
  particlePoint: (point: Vec2) => Vec2;
  particleVelocity: (velocity: Vec2) => Vec2;
  spray: (
    vehicle: VehicleEntity,
    tireIndex: number,
    wheelIndex: number,
    point: Vec2,
    velocity: Vec2,
    radiusPx: number,
    amount: number,
    energy: number,
  ) => boolean;
  smoke?: (source: {
    point: Vec2;
    amount: number;
    flow: Vec2;
    radiusPx: number;
    swirlPx: number;
  }) => void;
};

/** Tire slip drives paint spray and smoke with the same rules for player and companions. */
export function emitVehicleTireEffects(
  vehicle: VehicleEntity,
  wheels: readonly WheelSample[],
  wheelOffset: number,
  dt: number,
  travel: Vec2,
  flowVelocity: Vec2,
  view: TireEmissionView,
  previewBurnout = false,
) {
  const sim = vehicle.sim;
  sim.car.tires.forEach((tire, index) => {
    const emission = tireSmokeEmission(
      sim,
      tire,
      dt,
      flowVelocity,
      view.zoom,
      view.particlePoint,
      previewBurnout && !tire.front,
    );
    if (!emission) return;
    const contact = sim.body.world(tire.local);
    const fling = tireSplatterDirection(
      emission.burnout,
      sim.body.angle,
      tire.angle,
      sim.body.velocityAt(contact),
      travel,
    );
    const wet = view.spray(
      vehicle,
      index,
      wheelOffset + index,
      wheels[index].point,
      view.particleVelocity(fling),
      wheels[index].radiusPx,
      dt * (emission.burnout ? 85 : 48) * emission.strength,
      clamp(0.75 + tire.slipSpeedMps / 12 + magnitude(sim.body.velocityAt(contact)) / 28, 0.8, 1.9),
    );
    view.smoke?.({
      point: emission.point,
      amount: wet ? emission.amount * 0.3 : emission.amount,
      flow: emission.flow,
      radiusPx: emission.radiusPx,
      swirlPx: emission.swirlPx,
    });
  });
}
