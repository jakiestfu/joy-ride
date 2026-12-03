/** Runtime mix trims after build-time loudness matching; physics/proximity still control gain. */
export const audioMixDb = {
  engine: -9.9,
  engineShutdown: -8.4,
  tire: -12,
  horn: -26,
  boost: -20,
  flamethrower: -20,
  // Additional trim after the shared flame voice.
  rocketFlight: -3,
  collision: -17,
  crush: -18,
  machineGun: -22,
  ricochet: -21,
  rocketLaunch: -19,
  rocketExplosion: -18,
  combustibleExplosion: -18,
  burningFire: -20,
  ghostMode: -22,
} as const;

export const gainFromDb = (decibels: number) => 10 ** (decibels / 20);
