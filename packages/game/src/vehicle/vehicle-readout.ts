import type { EngineAudio } from '../audio/engine-audio';
import { magnitude } from './simulation';
import type { VehicleEntity } from './vehicle-entity';

export function vehicleReadout(
  vehicle: VehicleEntity,
  sound: Pick<EngineAudio, 'rpm' | 'gear' | 'redlineRpm'> | null,
  points: number,
  totalPoints?: number,
) {
  const { sim } = vehicle;
  const car = sim.car;
  const redline = sound?.redlineRpm ?? 8000;
  const gear = sound?.gear;
  return {
    speed: (sim.paused ? 0 : magnitude(sim.body.velocity)) * 2.2369362921,
    rpm: sound?.rpm ?? 0,
    gear: gear == null || gear === 0 ? ('N' as const) : gear,
    maxRpm: Math.ceil(redline / 1000) * 1000,
    redlineRpm: redline,
    hp: car.health,
    maxHp: car.maxHealth,
    points,
    totalPoints,
    maxPoints: totalPoints ?? 999999,
  };
}
