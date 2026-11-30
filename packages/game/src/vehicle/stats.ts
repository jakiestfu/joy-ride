import { minimumTurnRadius, type VehiclePreset } from './presets';

export type VehicleStat = { label: string; value: number };

/** Relative arcade ratings across the supplied garage, not manufacturer figures. */
export function vehicleStats(
  preset: VehiclePreset,
  garage: readonly VehiclePreset[],
): VehicleStat[] {
  const metrics = [
    { label: 'Speed', read: (car: VehiclePreset) => car.engineForceN / car.rollingResistance },
    { label: 'Acceleration', read: (car: VehiclePreset) => car.engineForceN / car.massKg },
    {
      label: 'Handling',
      read: (car: VehiclePreset) =>
        car.corneringAccelerationMps2 / Math.sqrt(minimumTurnRadius(car)),
    },
    {
      label: 'Drift',
      read: (car: VehiclePreset) => car.drift.slipAngleRad / car.drift.entrySpeedMps,
    },
    { label: 'Braking', read: (car: VehiclePreset) => car.handbrakeDecelerationMps2 },
  ];
  return metrics.map(({ label, read }) => {
    const values = garage.map(read);
    const low = Math.min(...values),
      high = Math.max(...values);
    const relative = high === low ? 0.5 : (read(preset) - low) / (high - low);
    return { label, value: Math.round(20 + relative * 80) };
  });
}
