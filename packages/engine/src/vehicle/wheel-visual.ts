import type { VehiclePreset } from './presets';

// Keep the simulated wheels compact so their visible shoulder aligns with the
// painted fenders, with no screen-space clipping at full lock.
export function wheelVisualSize(preset: VehiclePreset) {
  const { tireLengthM, tireWidthM } = preset.geometry;
  if (!preset.image) return { length: tireLengthM, width: tireWidthM };
  return {
    length: tireLengthM * (preset.image.wheelVisualScale?.length ?? 0.64),
    width: tireWidthM * (preset.image.wheelVisualScale?.width ?? 0.82),
  };
}

export function wheelOuterExtent(
  halfTrack: number,
  length: number,
  width: number,
  steerAngle: number,
) {
  return (
    halfTrack +
    (Math.abs(Math.sin(steerAngle)) * length + Math.abs(Math.cos(steerAngle)) * width) / 2
  );
}
