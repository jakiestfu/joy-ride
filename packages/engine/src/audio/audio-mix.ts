/** Mix trims in dB; gainFromDb converts them to Web Audio's linear gain. */
export const audioMixDb = {
  engine: -9.9,
  engineShutdown: -8.4,
  tire: -19.2,
  horn: -20,
  boost: -24.4,
  flamethrower: -20.9,
  rocketFlight: -6.9,
  collision: -15.4,
  crush: -14,
  machineGun: -17.7,
  ricochet: -15.4,
  rocketLaunch: -12.8,
  rocketExplosion: -17.1,
  combustibleExplosion: -17.1,
  burningFire: -15.9,
  electricCharge: -20,
  electricBolt: -12,
  ghostMode: -23,
  attractor: -21,
} as const;

export const gainFromDb = (decibels: number) => 10 ** (decibels / 20);
