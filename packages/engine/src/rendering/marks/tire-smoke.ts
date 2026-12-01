import {
  clamp,
  magnitude,
  plus,
  rotate,
  times,
  v,
  type Simulation,
  type Tire,
  type Vec2,
} from '../../vehicle/simulation';

export type TireSmokeEmission = {
  point: Vec2;
  amount: number;
  flow: Vec2;
  radiusPx: number;
  swirlPx: number;
  strength: number;
  burnout: boolean;
};

/** The contact emission used by both the vehicle renderer and effects gallery. */
export function tireSmokeEmission(
  sim: Simulation,
  tire: Tire,
  dt: number,
  flowVelocity: Vec2,
  zoom: number,
  project: (world: Vec2) => Vec2,
  previewBurnout = false,
): TireSmokeEmission | null {
  const burnout = !tire.front && (tire.spinning || previewBurnout);
  if (!tire.skidding && !previewBurnout) return null;
  const strength = burnout
    ? 0.38 + 0.62 * tire.heat
    : clamp(tire.slip * (0.22 + tire.heat * 0.78), 0, 1);
  if (strength < 0.05) return null;

  const carSpeed = magnitude(sim.body.velocity);
  const travel =
    carSpeed > 0.1 ? times(sim.body.velocity, -1 / carSpeed) : rotate(v(-1), sim.body.angle);
  const backward = v(travel.x, -travel.y);
  const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
  const side = v(-forward.y, forward.x);
  const tireSide = Math.sign(tire.local.y) || 1;
  const shoulder = sim.body.world(
    plus(tire.local, v(0, tireSide * sim.car.preset.geometry.tireWidthM * 0.53)),
  );
  return {
    point: project(shoulder),
    amount: dt * (tire.front ? 3 : burnout ? 12 : 6.5) * strength,
    flow: plus(
      times(flowVelocity, burnout ? 0.08 : 0.22),
      plus(
        times(
          backward,
          (burnout ? 110 + Math.min(18, Math.abs(tire.wheelSurfaceSpeedMps) * 3) : 125) * strength,
        ),
        times(side, tireSide * (burnout ? 64 : 45) * strength),
      ),
    ),
    radiusPx: (burnout ? 0.8 : 0.55 + tire.heat * 0.16) * zoom,
    swirlPx: tireSide * (burnout ? 85 : 105) * strength,
    strength,
    burnout,
  };
}
