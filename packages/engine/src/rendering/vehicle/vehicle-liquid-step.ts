import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import type { Vec2 } from '../../vehicle/simulation';
import type { FireMask } from '../fire/fire-mask';
import type { TirePaintSource } from '../marks/tire-paint';
import type { GroundLiquids } from '../fluid/ground-liquids';
import { applyVehicleLiquidContacts } from './vehicle-liquid-contact';
import { recordDriveTiming } from '../performance';

export type WheelSample = {
  point: Vec2;
  velocity: Vec2;
  radiusPx: number;
  slip: number;
  paint: ReturnType<VehicleEntity['tirePaint']['coating']>;
};

type LiquidStepView = {
  particlePoint: (world: Vec2) => Vec2;
  particleVelocity: (world: Vec2) => Vec2;
  documentPoint: (world: Vec2) => Vec2;
  particleScale: number;
  fading: boolean;
  emitFire: (mask: FireMask, dt: number) => void;
};

type TirePaintSources =
  readonly (TirePaintSource | null)[] | ((points: readonly Vec2[]) => (TirePaintSource | null)[]);

/** Step shared liquid once, then apply each vehicle's wheel contacts in order. */
export function stepVehicleLiquids(
  liquids: GroundLiquids,
  vehicle: VehicleEntity,
  companions: readonly VehicleEntity[],
  dt: number,
  driven: boolean,
  tirePaintSources: TirePaintSources,
  view: LiquidStepView,
): {
  tires: WheelSample[];
  companionTires: { vehicle: VehicleEntity; tires: WheelSample[] }[];
} {
  const sample = (source: VehicleEntity): WheelSample[] => {
    const sim = source.sim;
    if (sim.mode !== 'car' || source.isGhost) return [];
    return sim.car.tires.map((tire, index) => {
      const world = sim.body.world(tire.local);
      return {
        point: view.particlePoint(world),
        velocity: view.particleVelocity(sim.body.velocityAt(world)),
        radiusPx: sim.car.preset.geometry.tireWidthM * view.particleScale * 0.7,
        slip: tire.slip,
        paint: source.tirePaint.coating(index),
      };
    });
  };
  const tires = sample(vehicle);
  const companionTires = companions.map((other) => ({ vehicle: other, tires: sample(other) }));

  const liquidsStarted = performance.now();
  liquids.step(dt, [...tires, ...companionTires.flatMap((entry) => entry.tires)]);
  recordDriveTiming('liquid.ground', liquidsStarted);
  const emissionStarted = performance.now();
  for (const mask of liquids.burningMasks()) view.emitFire(mask, dt);
  recordDriveTiming('liquid.fireEmission', emissionStarted);
  recordDriveTiming('liquids.step', liquidsStarted);

  const paintStarted = performance.now();
  const paintFor = (target: VehicleEntity) =>
    typeof tirePaintSources === 'function'
      ? tirePaintSources(
          target.sim.car.tires.map((tire) => view.documentPoint(target.sim.body.world(tire.local))),
        )
      : target === vehicle
        ? tirePaintSources
        : [];
  applyVehicleLiquidContacts(
    vehicle,
    liquids.wheelContacts.slice(0, tires.length),
    tires.map((tire) => tire.point),
    dt,
    view.particleScale,
    driven,
    !view.fading,
    paintFor(vehicle),
  );
  let contactOffset = tires.length;
  for (const { vehicle: other, tires: wheels } of companionTires) {
    applyVehicleLiquidContacts(
      other,
      liquids.wheelContacts.slice(contactOffset, contactOffset + wheels.length),
      wheels.map((tire) => tire.point),
      dt,
      view.particleScale,
      true,
      !view.fading,
      paintFor(other),
    );
    contactOffset += wheels.length;
  }
  recordDriveTiming('tirePaint.step', paintStarted);
  return { tires, companionTires };
}
