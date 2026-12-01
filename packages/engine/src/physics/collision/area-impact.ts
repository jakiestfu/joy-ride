/** Shared object response for rockets, lightning and host-authored area impacts. */
export type AreaImpact = {
  radiusPx: number;
  coreRadiusPx: number;
  damage: number;
  impulse: number;
  /** Optional scene-space shove direction. Omit for the usual radial explosion. */
  impulseDirection?: { x: number; y: number };
  ignite: boolean;
};
export const rocketImpactDefaults = {
  radiusPx: 92,
  coreRadiusPx: 25,
  damage: 100,
  impulse: 1,
  ignite: true,
} satisfies AreaImpact;
export function rocketAreaImpact(strength = 1): AreaImpact {
  const power = Number.isFinite(strength) ? Math.max(0.1, Math.min(3, strength)) : 1;
  return {
    radiusPx: Math.max(40, rocketImpactDefaults.radiusPx * power),
    coreRadiusPx: rocketImpactDefaults.coreRadiusPx * power,
    damage: rocketImpactDefaults.damage * power,
    impulse: rocketImpactDefaults.impulse * power,
    ignite: rocketImpactDefaults.ignite,
  };
}
