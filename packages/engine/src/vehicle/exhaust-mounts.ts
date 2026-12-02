import type { VehiclePreset } from './presets';

export type VehicleExhaustMount = { xM: number; yM: number };

/** Body-local outlets shared by pipe mouths, smoke, fire, and the editor.
 * Explicit points need not mirror: side exits and asymmetric pipes are valid.
 * An empty list intentionally disables exhaust outlets. */
export function vehicleExhaustMounts(preset: VehiclePreset): VehicleExhaustMount[] {
  if (preset.exhaust.outlets) return preset.exhaust.outlets.map((mount) => ({ ...mount }));
  const length = preset.geometry.lengthM * (preset.image?.scale ?? 1);
  const spread = preset.geometry.widthM * 0.3;
  const layout = preset.exhaust.layout;
  const sides =
    layout === 'left-right'
      ? [-spread, spread]
      : layout === 'left'
        ? [-spread]
        : layout === 'right'
          ? [spread]
          : [0];
  return sides.map((yM) => ({ xM: -length / 2 - 0.025, yM }));
}
