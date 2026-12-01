import type { Vec2 } from '../../vehicle/simulation';
import { liquidConfig } from '../../physics/liquid/liquid-config';
import { connectWetFields, sampleWetGrid } from './wet-connectivity';
import type { GroundField } from './ground-liquids';
import { connectedLiquidRegion, liquidFieldRect } from './liquid-field-region';

/** Build the bounded wet-contact graph only when an electrical discharge occurs. */
export function conductLiquidFields(
  fields: readonly GroundField[],
  sources: readonly Vec2[],
  radius = 0,
) {
  const selected = connectedLiquidRegion(
    fields.filter((field) => liquidConfig[field.kind].conductive),
    sources,
    radius,
  );
  return connectWetFields(
    selected.map((field) =>
      sampleWetGrid(field.fluid.captureFuel(), field.resolution, liquidFieldRect(field)),
    ),
    sources,
    radius,
  );
}
