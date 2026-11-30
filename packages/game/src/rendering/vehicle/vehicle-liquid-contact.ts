import { magnitude, type Vec2 } from '../../vehicle/simulation';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import { liquidFamily, liquidStatusEffect } from '../../physics/liquid/liquid-config';
import type { LiquidContact } from '../fluid/ground-liquids';
import type { TirePaintSource } from '../marks/tire-paint';
import { vehicleContactModifiers } from '../../vehicle/status-effects';

/** Apply one shared liquid solver's sampled wheel contacts to a single vehicle. */
export function applyVehicleLiquidContacts(
  vehicle: VehicleEntity,
  contacts: readonly (LiquidContact | undefined)[],
  tirePoints: readonly Vec2[],
  dt: number,
  pixelsPerMeter: number,
  driven: boolean,
  effectsEnabled: boolean,
  paintSources: readonly (TirePaintSource | null)[] = [],
): void {
  const { sim, tirePaint } = vehicle;
  if (sim.mode !== 'car') return;
  const mudContacts: number[] = [];
  sim.car.statusEffects.setContacts('mud', vehicleContactModifiers.mud, mudContacts);
  if (vehicle.isGhost) {
    sim.car.tires.forEach((_, index) => tirePaint.pauseTrack(index));
    return;
  }
  tirePaint.step(
    driven
      ? sim.car.tires.map((tire) => magnitude(sim.body.velocityAt(sim.body.world(tire.local))) * dt)
      : [],
  );
  if (!effectsEnabled) {
    sim.car.tires.forEach((_, index) => tirePaint.pauseTrack(index));
    return;
  }
  sim.car.tires.forEach((tire, index) => {
    const liquid = contacts[index];
    const materials = liquid?.materials ?? [];
    const defaultFamily = (family: string) =>
      materials.some((kind) => liquidFamily(kind) === family && !liquidStatusEffect(kind));
    const applyMaterialEffects = () => {
      for (const kind of materials) {
        const effect = liquidStatusEffect(kind);
        if (effect) sim.car.statusEffects.apply(`liquid:${kind}`, effect, index);
      }
    };
    if (materials.some((kind) => liquidFamily(kind) === 'water')) {
      sim.car.washWheel(index);
      tirePaint.wash(index, liquid?.paints ?? []);
      if (!liquid?.paints?.length) {
        applyMaterialEffects();
        return;
      }
    }
    if (defaultFamily('oil')) sim.car.coatWithOil(index);
    if (materials.some((kind) => liquidFamily(kind) === 'mud')) {
      if (defaultFamily('mud')) sim.car.coatWithMud(index);
      mudContacts.push(index);
    }
    applyMaterialEffects();
    for (const source of liquid?.paints ?? (liquid?.paint ? [liquid.paint] : []))
      tirePaint.touch(index, source);
    tirePaint.touch(index, paintSources[index] ?? null);
    if (!driven) {
      tirePaint.pauseTrack(index);
      return;
    }
    const coating = tirePaint.coating(index);
    // A fresh single-color tire is visually swallowed by its matching puddle.
    // Older pigment remains visible after mixing and is drawn above the pool.
    const overPuddle =
      materials.length > 0 && !!liquid?.paint && coating?.color !== liquid.paint.color;
    const wetSource =
      (liquid?.paints?.length ?? (liquid?.paint ? 1 : 0)) > 0 || !!paintSources[index];
    if (wetSource)
      tirePaint.trackWet(
        index,
        tirePoints[index],
        -sim.body.angle - tire.angle,
        sim.car.preset.geometry.tireWidthM,
        pixelsPerMeter,
        tire.slip,
        overPuddle && !paintSources[index],
      );
    else
      tirePaint.track(
        index,
        tirePoints[index],
        -sim.body.angle - tire.angle,
        sim.car.preset.geometry.tireWidthM,
        pixelsPerMeter,
        overPuddle,
        tire.slip,
      );
  });
  sim.car.statusEffects.setContacts('mud', vehicleContactModifiers.mud, mudContacts);
}
