import { vehiclePresets, type VehiclePreset } from '@joy-ride/engine/vehicles';

// Every stock car uses one metre-to-pixel scale. Fitting each car to its own
// length makes long vehicles look narrower than short ones in the same editor.
const stockLengthM = Math.max(
  6.8,
  ...Object.values(vehiclePresets).map(({ geometry }) => geometry.lengthM + 2.4),
);
const stockWidthM = Math.max(
  4.8,
  ...Object.values(vehiclePresets).map(({ geometry }) => geometry.widthM + 2.6),
);

export function vehiclePreviewScale(preset: VehiclePreset, width: number, height: number) {
  // Only a custom vehicle larger than the stock fleet needs additional room.
  return Math.min(
    width / (28 * Math.max(stockLengthM, preset.geometry.lengthM + 2.4)),
    height / (28 * Math.max(stockWidthM, preset.geometry.widthM + 2.6)),
  );
}
