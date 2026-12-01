import type { Vec2 } from './simulation';
import type { VehiclePreset } from './presets';

export type LightningProfile = {
  rangeM?: number;
  /** Soft preference for the vehicle nose. Zero restores nearest-only targeting. */
  forwardBias?: number;
  chargeSeconds?: number;
  statusSeconds?: number;
  speedFactor?: number;
  impactRadiusM?: number;
  damage?: number;
  impulse?: number;
  ignite?: boolean;
};
export const lightningDefaults: Required<LightningProfile> = {
  rangeM: 10,
  forwardBias: 1.5,
  chargeSeconds: 1.1,
  statusSeconds: 4,
  speedFactor: 0.5,
  impactRadiusM: 1.6,
  damage: 75,
  impulse: 1,
  ignite: true,
};
export function lightningProfile(preset: VehiclePreset): Required<LightningProfile> {
  const result = { ...lightningDefaults, ...preset.lightning };
  for (const name of Object.keys(lightningDefaults) as (keyof LightningProfile)[]) {
    if (name === 'ignite') continue;
    const value = result[name];
    if (!Number.isFinite(value) || value < 0) result[name] = lightningDefaults[name];
  }
  result.forwardBias = Math.max(0, Math.min(4, result.forwardBias));
  result.rangeM = Math.max(1, Math.min(30, result.rangeM));
  result.chargeSeconds = Math.max(0.1, Math.min(10, result.chargeSeconds));
  result.speedFactor = Math.max(0.1, Math.min(1, result.speedFactor));
  result.statusSeconds = Math.max(0.1, Math.min(30, result.statusSeconds));
  result.impactRadiusM = Math.max(0.1, Math.min(10, result.impactRadiusM));
  result.damage = Math.min(10000, result.damage);
  result.impulse = Math.min(4, result.impulse);
  result.ignite = typeof result.ignite === 'boolean' ? result.ignite : lightningDefaults.ignite;
  return result;
}

/** Default reach is one third of the visible width. Explicit metre ranges stay fixed. */
export function lightningRangeM(
  preset: VehiclePreset,
  viewportWidth?: number,
  pixelsPerMetre = 28,
) {
  const profile = lightningProfile(preset);
  if (
    preset.lightning?.rangeM !== undefined ||
    !Number.isFinite(viewportWidth) ||
    !viewportWidth ||
    pixelsPerMetre <= 0
  )
    return profile.rangeM;
  return Math.max(4, Math.min(60, viewportWidth / (3 * pixelsPerMetre)));
}

/** Document-space priority: behind/flank targets remain available as fallbacks. */
export function lightningTargetScore(from: Vec2, to: Vec2, heading: number, forwardBias: number) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const alignment =
    distance > 0.001 ? (dx * Math.cos(heading) - dy * Math.sin(heading)) / distance : 1;
  return distance * (1 + Math.max(0, forwardBias) * (1 - Math.max(-1, Math.min(1, alignment))));
}

/** Fixed-step charge state. Object discovery and damage belong to the world. */
export class LightningWeapon {
  charging = false;
  charge = 0;
  target: Vec2 | null = null;
  dischargeAge = Infinity;
  dischargeId = 0;
  dischargeTargets: Vec2[] = [];
  dischargePaths: Vec2[][] = [];
  private pending = false;
  private elapsed = 0;
  captureState() {
    return cloneState({
      charging: this.charging,
      charge: this.charge,
      target: this.target,
      dischargeAge: this.dischargeAge,
      dischargeId: this.dischargeId,
      dischargeTargets: this.dischargeTargets,
      dischargePaths: this.dischargePaths,
      pending: this.pending,
      elapsed: this.elapsed,
    });
  }
  restoreState(state: ReturnType<LightningWeapon['captureState']>) {
    const restored = cloneState(state);
    this.charging = restored.charging;
    this.charge = restored.charge;
    this.target = restored.target;
    this.dischargeAge = restored.dischargeAge;
    this.dischargeId = restored.dischargeId;
    this.dischargeTargets = restored.dischargeTargets;
    this.dischargePaths = restored.dischargePaths;
    this.pending = restored.pending;
    this.elapsed = restored.elapsed;
  }

  get visual() {
    const discharged = this.dischargeAge < 0.6;
    return {
      phase: discharged
        ? ('discharged' as const)
        : this.charging
          ? ('charging' as const)
          : ('idle' as const),
      charge: this.charge,
      target: discharged
        ? (this.dischargeTargets[0] ?? this.dischargePaths[0]?.[0] ?? null)
        : this.target,
      dischargeAge: this.dischargeAge,
      dischargeId: this.dischargeId,
      branches: this.dischargeTargets,
      paths: this.dischargePaths,
    };
  }

  step(seconds: number, held: boolean, capacity: number) {
    this.dischargeAge += seconds;
    if (this.dischargeAge > 0.6) {
      this.dischargeTargets = [];
      this.dischargePaths = [];
    }
    this.charging = held;
    if (!held) {
      this.charge = this.elapsed = 0;
      this.target = null;
      return;
    }
    this.elapsed += seconds;
    this.charge = Math.min(1, this.elapsed / capacity);
    if (this.elapsed >= capacity) {
      this.charge = 1;
      this.pending = true;
      this.elapsed = 0;
      this.charging = false;
    }
  }
  takeDischarge() {
    const pending = this.pending;
    this.pending = false;
    return pending;
  }
  discharge(targets: readonly Vec2[], paths: readonly (readonly Vec2[])[] = []) {
    this.dischargeTargets = targets.map((point) => ({ ...point }));
    this.dischargePaths = paths.map((path) => path.map((point) => ({ ...point })));
    this.dischargeAge = 0;
    this.dischargeId++;
  }
  reset() {
    this.charging = this.pending = false;
    this.charge = this.elapsed = this.dischargeId = 0;
    this.target = null;
    this.dischargeAge = Infinity;
    this.dischargeTargets = [];
    this.dischargePaths = [];
  }
}
import { cloneState } from '../state/clone-state';
