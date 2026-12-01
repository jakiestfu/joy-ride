import type { Vec2 } from '../../vehicle/simulation';
import {
  liquidFamily,
  liquidConceptMaterial,
  liquidConfig,
  liquidResidue,
  type LiquidKind,
} from '../../physics/liquid/liquid-config';
import type { TirePaintSource } from '../marks/tire-paint';
import type { GroundField, LiquidContact } from './ground-liquids';

/** Convert live patch coverage into one actual-kind wheel contact and pigment pickup. */
export function sampleLiquidContact(
  fields: readonly GroundField[],
  point: Vec2,
  coverageAt: (field: GroundField, point: Vec2) => number,
  localPoint: (field: GroundField, point: Vec2) => Vec2,
): LiquidContact {
  let weight = 0,
    opacity = 0,
    distanceM = 0;
  const materials = new Set<LiquidKind>();
  let splashFieldId: number | null = null;
  const mixed = [0, 0, 0],
    sourceIds: number[] = [];
  const paints: TirePaintSource[] = [];
  for (const field of fields) {
    const coverage = coverageAt(field, point);
    if (coverage > 0.12) splashFieldId = field.id;
    if (coverage > 0.1) materials.add(field.kind);
    if (
      (liquidFamily(field.kind) === 'water' && !liquidConceptMaterial(field.kind)) ||
      coverage < 0.04
    )
      continue;
    const pigmentColor = field.fluid.colorAt?.(localPoint(field, point)) ?? field.color;
    paints.push({
      id: `liquid:${field.id}`,
      color: `rgb(${pigmentColor.map((channel) => Math.round(channel)).join(' ')})`,
      opacity: Math.min(1, coverage),
      distanceM:
        field.elementProfile?.distanceM ??
        (liquidConceptMaterial(field.kind)
          ? liquidResidue(field.kind).carryM
          : liquidConfig[field.kind].treadDistanceM),
      material: liquidResidue(field.kind),
    });
    sourceIds.push(field.id);
    for (let channel = 0; channel < 3; channel++)
      mixed[channel] += pigmentColor[channel] * coverage;
    weight += coverage;
    opacity = 1 - (1 - opacity) * (1 - coverage);
    distanceM = Math.max(
      distanceM,
      field.elementProfile?.distanceM ?? liquidConfig[field.kind].treadDistanceM,
    );
  }
  const source = weight
    ? {
        id: `liquid:${sourceIds.join(',')}`,
        color: `rgb(${mixed.map((channel) => Math.round(channel / weight)).join(' ')})`,
        opacity,
        distanceM,
      }
    : null;
  return {
    materials: [...materials],
    paint: source,
    paints,
    splashFieldId,
  };
}
