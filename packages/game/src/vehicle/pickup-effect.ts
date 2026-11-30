import { liquidColor, type LiquidColorInput } from '../physics/liquid/liquid-config';

export type PickupEffectInput = {
  color: LiquidColorInput;
  /** Pickup travel direction relative to the body: 0 = toward the nose, PI/2 = left. */
  angle: number;
  /** Relative contact speed in metres per second. */
  velocity: number;
  /** Contact in normalized body coordinates, centered at zero; +X nose, +Y left. */
  origin?: { x: number; y: number };
};
export type PickupPulse = {
  color: readonly [number, number, number];
  angle: number;
  strength: number;
  velocity: number;
  origin: { x: number; y: number } | null;
  /** Chosen once per pickup; the optical pattern stays coherent throughout its life. */
  variation: number;
  age: number;
  duration: number;
};

/** Fixed-step optical state only; pickups never alter handling or health. */
export class VehiclePickupEffect {
  private pulses: PickupPulse[] = [];
  constructor(private readonly random: () => number = Math.random) {}
  get active(): readonly PickupPulse[] {
    return this.pulses;
  }
  trigger({ color, angle, velocity, origin }: PickupEffectInput) {
    if (!Number.isFinite(angle) || !Number.isFinite(velocity))
      throw new RangeError('Pickup angle and velocity must be finite');
    if (
      origin &&
      (!Number.isFinite(origin.x) ||
        !Number.isFinite(origin.y) ||
        Math.abs(origin.x) > 0.5 ||
        Math.abs(origin.y) > 0.5)
    )
      throw new RangeError('Pickup origin must lie within normalized body coordinates [-0.5, 0.5]');
    const rgb = liquidColor(color);
    const strength = Math.min(1, Math.abs(velocity) / 32);
    this.pulses.push({
      color: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255],
      angle: Math.atan2(Math.sin(angle), Math.cos(angle)),
      strength,
      velocity: Math.abs(velocity),
      origin: origin ? { ...origin } : null,
      variation: this.random(),
      age: 0,
      duration: 0.38 - strength * 0.1,
    });
    if (this.pulses.length > 3) this.pulses.shift();
  }
  step(seconds: number) {
    if (!this.pulses.length || !Number.isFinite(seconds) || seconds <= 0) return;
    for (const pulse of this.pulses) pulse.age += seconds;
    this.pulses = this.pulses.filter((pulse) => pulse.age < pulse.duration);
  }
  reset() {
    this.pulses = [];
  }
  captureState() {
    return structuredClone(this.pulses);
  }
  restoreState(state: PickupPulse[]) {
    this.pulses = structuredClone(state);
  }
}
