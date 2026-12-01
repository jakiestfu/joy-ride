import { machineGunProfile, rocketProfile, type VehiclePreset } from '../../vehicle/presets';

/** Public spelling follows the data-jr-combustible attribute. */
export const combustibleConfig = {
  defaultHealth: 100,
  smokeFraction: 0.5,
  smoulderFraction: 0.35,
  ignitionFraction: 0.25,
  damagePerSecond: 48,
  burnDownSeconds: 8,
  impactDamagePerMps: 3.5,
  explosionSeconds: 0.8,
  fireballSeconds: 0.38,
  blastRadiusPx: 78,
} as const;

export const objectPointsConfig = {
  pixelsPerTenPoints: 2500,
  minimum: 10,
  maximum: 1000,
} as const;

/** Per-element seconds; a destructible-specific value takes precedence over the shared option. */
export function objectBurnLifetime(element?: Element | null): number | undefined {
  const raw =
    element?.getAttribute?.('data-jr-breakable-burn-lifetime') ??
    element?.getAttribute?.('data-jr-burnable-burn-seconds');
  if (raw == null || raw.trim() === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Default score is one game-like ten-point step per area; an attribute overrides it. */
export function objectPoints(element: Element, width: number, height: number): number {
  const area = Math.max(0, width) * Math.max(0, height);
  const fallback = Math.min(
    objectPointsConfig.maximum,
    Math.max(
      objectPointsConfig.minimum,
      Math.round(area / objectPointsConfig.pixelsPerTenPoints) * 10,
    ),
  );
  return objectNumber(element, 'data-jr-points', fallback);
}

export type CombustibleWeapon = 'bullet' | 'rocket' | 'flame';
export type CombustibleStage = 'intact' | 'smoking' | 'smouldering' | 'burning' | 'exploded';

/** Shared health and burn lifecycle for DOM objects and vehicles. */
export class Burnable {
  health: number;
  explodedAt: number | null = null;
  blastQueued = false;
  blastAge = 0;
  lastBlastEmission = -Infinity;
  lastDamageAt = -Infinity;
  healthBarShownAt = -Infinity;

  constructor(public maxHealth: number = combustibleConfig.defaultHealth) {
    this.maxHealth = Math.max(1, maxHealth);
    this.health = this.maxHealth;
  }

  get stage(): CombustibleStage {
    return combustibleStage(this.health, this.maxHealth);
  }

  get healthFraction(): number {
    return this.health / this.maxHealth;
  }

  resetBurnable(maxHealth = this.maxHealth) {
    const healthChanged = this.health !== Math.max(1, maxHealth);
    this.maxHealth = Math.max(1, maxHealth);
    this.health = this.maxHealth;
    this.explodedAt = null;
    this.blastQueued = false;
    this.blastAge = 0;
    this.lastBlastEmission = -Infinity;
    this.lastDamageAt = healthChanged ? performance.now() : -Infinity;
    this.healthBarShownAt = this.lastDamageAt;
  }

  /** Returns true only for the hit that takes health to zero. */
  damage(amount: number, now = performance.now()): boolean {
    if (this.explodedAt !== null || !Number.isFinite(amount) || amount <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    if (now - this.lastDamageAt >= 2900) this.healthBarShownAt = now;
    this.lastDamageAt = now;
    if (this.health > 0) return false;
    this.explodedAt = now;
    return true;
  }

  /** Quick reveal on contact, then a short hold and fade. */
  healthBarAlpha(now = performance.now()) {
    const age = now - this.lastDamageAt;
    if (this.stage === 'burning' && this.health > 0)
      return Math.max(0, Math.min(1, (now - this.healthBarShownAt) / 120));
    if (age < 0 || age >= 2900) return 0;
    return Math.min(1, (now - this.healthBarShownAt) / 120, (2900 - age) / 650);
  }
}

export const vehicleCombustionConfig = {
  defaultHealth: 600,
  impactThresholdMps: 3,
  impactDamagePerMps: 5.5,
  maxImpactDamageFraction: 0.3,
  burningDamagePerSecond: 14,
  respawnSeconds: 2.5,
} as const;

export function combustibleStage(health: number, maximum: number): CombustibleStage {
  if (health <= 0) return 'exploded';
  const fraction = health / Math.max(maximum, 0.001);
  if (fraction <= combustibleConfig.ignitionFraction) return 'burning';
  if (fraction <= combustibleConfig.smoulderFraction) return 'smouldering';
  if (fraction <= combustibleConfig.smokeFraction) return 'smoking';
  return 'intact';
}

/** Shared 50%-to-zero progression for visible emissions and the fire loop. */
export function combustibleBurnProgress(health: number, maximum: number): number {
  const remaining = health / Math.max(maximum, 0.001);
  return Math.max(
    0,
    Math.min(1, (combustibleConfig.smokeFraction - remaining) / combustibleConfig.smokeFraction),
  );
}

export function combustibleSourceRadius(width: number, height: number, progress: number): number {
  const size = Math.max(1, Math.min(width, height));
  return Math.max(13, size * 0.28) + size * 0.52 * Math.max(0, Math.min(1, progress));
}

/** One visual profile for every living combustible, regardless of its sprite or DOM source. */
export function combustibleEmission(
  health: number,
  maximum: number,
  width: number,
  height: number,
) {
  const stage = combustibleStage(health, maximum);
  if (stage === 'intact' || stage === 'exploded') return null;
  const progress = combustibleBurnProgress(health, maximum);
  const fireProgress =
    stage === 'burning'
      ? Math.max(0, 1 - health / Math.max(maximum * combustibleConfig.ignitionFraction, 0.001))
      : 0;
  return {
    stage,
    age: 0.19,
    spreadSeconds: 0,
    burnSeconds: 0.8,
    fixedRadius: combustibleSourceRadius(width, height, progress),
    intensity: stage === 'burning' ? 0.65 + fireProgress * 1.4 : 0,
    smokeOnly: stage !== 'burning',
    smokeRate: stage === 'burning' ? 10 + fireProgress * 4 : 18 + progress * 12,
  };
}

export function combustibleExplosionEmission(age: number) {
  return {
    age,
    spreadSeconds: 0,
    burnSeconds: combustibleConfig.fireballSeconds,
    blastAge: age,
    blastSeconds: combustibleConfig.fireballSeconds,
    smokeRate: 12,
  };
}

export function combustibleAudioLevel(health: number, maximum: number): number {
  return combustibleStage(health, maximum) === 'intact' || health <= 0
    ? 0
    : 0.06 + combustibleBurnProgress(health, maximum) * 0.94;
}

export function combustibleDamage(
  weapon: CombustibleWeapon,
  preset: VehiclePreset,
  seconds = 0,
): number {
  const dps = combustibleConfig.damagePerSecond;
  if (weapon === 'bullet') return dps / (2 * machineGunProfile(preset).roundsPerSecond);
  if (weapon === 'rocket') return dps / rocketProfile(preset).roundsPerSecond;
  return dps * Math.max(0, seconds);
}

export function combustibleBurnDownDamage(maxHealth: number, seconds: number, lifetime: number) {
  return (maxHealth * combustibleConfig.ignitionFraction * seconds) / lifetime;
}

export function objectNumber(element: Element, attribute: string, fallback: number): number {
  const value = Number(element.getAttribute(attribute));
  return Number.isFinite(value) && value >= 0 && element.hasAttribute(attribute) ? value : fallback;
}
