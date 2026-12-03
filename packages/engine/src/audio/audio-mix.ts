/** Runtime mix trims after build-time loudness matching; physics/proximity still control gain. */
export const audioMixDb = {
  engine: -9.9,
  engineShutdown: -8.4,
  tire: -12,
  horn: -20,
  boost: -8,
  flamethrower: -10,
  rocketFlight: -6.9,
  collision: -8,
  crush: -8,
  machineGun: -10,
  ricochet: -12,
  rocketLaunch: -9,
  rocketExplosion: -8,
  combustibleExplosion: -8,
  burningFire: -12,
  ghostMode: -16,
} as const;

export const gainFromDb = (decibels: number) => 10 ** (decibels / 20);
