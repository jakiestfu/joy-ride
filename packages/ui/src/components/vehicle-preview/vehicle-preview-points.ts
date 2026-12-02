import {
  machineGunProfile,
  vehicleExhaustMounts,
  vehicleLightMounts,
  type VehiclePreset,
} from '@joy-ride/engine/vehicles';

export type VehiclePoint =
  'front' | 'rear' | 'door' | 'roof' | 'headlights' | 'taillights' | 'exhaust';

/** Pure body-local authoring points; the preview only projects them through its camera. */
export function vehiclePreviewPoints(preset: VehiclePreset, point: VehiclePoint, exhaustIndex = 0) {
  if (point === 'exhaust')
    return vehicleExhaustMounts(preset).map(({ xM, yM }, index) => ({
      x: xM,
      y: yM,
      selected: index === exhaustIndex,
    }));
  const g = preset.geometry;
  let x: number, y: number;
  if (point === 'front' || point === 'rear') {
    x =
      point === 'front' ? (g.frontAxleXM ?? g.wheelbaseM / 2) : (g.rearAxleXM ?? -g.wheelbaseM / 2);
    y =
      (point === 'front'
        ? (g.frontTrackWidthM ?? g.trackWidthM)
        : (g.rearTrackWidthM ?? g.trackWidthM)) / 2;
  } else if (point === 'headlights' || point === 'taillights') {
    ({ xM: x, yM: y } = vehicleLightMounts(preset)[point]);
  } else if (point === 'door') {
    x = machineGunProfile(preset).xM;
    y = g.widthM * 0.43;
  } else ({ xM: x, yM: y } = preset.roofRocket);
  return (point === 'roof' ? [1] : [-1, 1]).map((side) => ({ x, y: y * side, selected: true }));
}
