import type { Vec2 } from '../../vehicle/simulation';
import { cloneState } from '../../state/clone-state';

export type ScreenShakeEvent =
  | 'crashLow'
  | 'crashMedium'
  | 'crashFast'
  | 'rocketExplosion'
  | 'combustibleExplosion'
  | 'lightning';
export type ScreenShakeProfile = {
  /** Peak camera displacement, in CSS pixels. */
  amplitudePx: number;
  /** The impulse dies away within this many milliseconds. */
  durationMs: number;
  /** Oscillation speed; the two axes use slightly different frequencies. */
  frequencyHz: number;
};
export type ScreenShakeProfiles = Record<ScreenShakeEvent, ScreenShakeProfile>;
export type ScreenShakeProfileOverrides = Partial<{
  [Event in ScreenShakeEvent]: Partial<ScreenShakeProfile>;
}>;

export const defaultScreenShakeProfiles: ScreenShakeProfiles = {
  crashLow: { amplitudePx: 0.65, durationMs: 85, frequencyHz: 17 },
  crashMedium: { amplitudePx: 1.35, durationMs: 125, frequencyHz: 19 },
  crashFast: { amplitudePx: 2.35, durationMs: 165, frequencyHz: 21 },
  rocketExplosion: { amplitudePx: 2.8, durationMs: 190, frequencyHz: 16 },
  lightning: { amplitudePx: 3.1, durationMs: 210, frequencyHz: 26 },
  combustibleExplosion: { amplitudePx: 3.3, durationMs: 215, frequencyHz: 17 },
};

type Impulse = {
  event: ScreenShakeEvent;
  startedAt: number;
  phase: number;
  amplitudePx: number;
  profile: ScreenShakeProfile;
};

export function crashShakeEvent(speedMps: number): ScreenShakeEvent | null {
  if (!Number.isFinite(speedMps) || speedMps < 0.8) return null;
  return speedMps < 3.5 ? 'crashLow' : speedMps < 8 ? 'crashMedium' : 'crashFast';
}

/** A bounded, canvas-only camera impulse. No DOM writes or extra render loop. */
export class ScreenShake {
  private enabled = true;
  private profiles: ScreenShakeProfiles = { ...defaultScreenShakeProfiles };
  private impulses: Impulse[] = [];
  private lastTriggered = new Map<ScreenShakeEvent, number>();
  private sequence = 0;

  captureState() {
    return {
      at: performance.now(),
      data: cloneState({
        enabled: this.enabled,
        profiles: this.profiles,
        impulses: this.impulses,
        lastTriggered: this.lastTriggered,
        sequence: this.sequence,
      }),
    };
  }
  restoreState(state: ReturnType<ScreenShake['captureState']>) {
    const restored = cloneState(state.data);
    this.enabled = restored.enabled;
    this.profiles = restored.profiles;
    this.impulses = restored.impulses;
    this.lastTriggered = restored.lastTriggered;
    this.sequence = restored.sequence;
    const shift = performance.now() - state.at;
    for (const impulse of this.impulses) impulse.startedAt += shift;
    for (const [event, time] of this.lastTriggered) this.lastTriggered.set(event, time + shift);
  }

  get active() {
    return this.impulses.length > 0;
  }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.reset();
  }
  setProfiles(overrides?: ScreenShakeProfileOverrides) {
    const profiles = { ...defaultScreenShakeProfiles };
    if (overrides)
      for (const event of Object.keys(profiles) as ScreenShakeEvent[]) {
        const supplied = overrides[event];
        if (!supplied) continue;
        const base = profiles[event];
        const bound = (value: number | undefined, fallback: number, min: number, max: number) =>
          value !== undefined && Number.isFinite(value)
            ? Math.max(min, Math.min(max, value))
            : fallback;
        profiles[event] = {
          amplitudePx: bound(supplied.amplitudePx, base.amplitudePx, 0, 6),
          durationMs: bound(supplied.durationMs, base.durationMs, 25, 300),
          frequencyHz: bound(supplied.frequencyHz, base.frequencyHz, 5, 35),
        };
      }
    this.profiles = profiles;
  }
  reset() {
    this.impulses.length = 0;
    this.lastTriggered.clear();
  }

  trigger(event: ScreenShakeEvent, scale = 1, now = performance.now()) {
    if (!this.enabled || !Number.isFinite(scale) || scale <= 0) return;
    const profile = this.profiles[event];
    if (!profile || profile.amplitudePx <= 0) return;
    // Repeated contacts in one collision solve should feel like one hit.
    if (now - (this.lastTriggered.get(event) ?? -Infinity) < 55) return;
    this.lastTriggered.set(event, now);
    this.impulses.push({
      event,
      startedAt: now,
      profile,
      amplitudePx: Math.min(5, profile.amplitudePx * Math.min(2, scale)),
      phase: ++this.sequence * 2.399963,
    });
    if (this.impulses.length > 4) this.impulses.shift();
  }

  sample(now: number): Vec2 {
    if (!this.enabled || !this.impulses.length) return { x: 0, y: 0 };
    let x = 0,
      y = 0;
    for (let index = this.impulses.length - 1; index >= 0; index--) {
      const impulse = this.impulses[index];
      const ageMs = Math.max(0, now - impulse.startedAt);
      if (ageMs >= impulse.profile.durationMs) {
        this.impulses.splice(index, 1);
        continue;
      }
      const progress = ageMs / impulse.profile.durationMs;
      const envelope = (1 - progress) ** 2;
      const phase = (ageMs * impulse.profile.frequencyHz * Math.PI * 2) / 1000;
      const amplitude = impulse.amplitudePx * envelope;
      x += Math.sin(phase + impulse.phase) * amplitude;
      y += Math.sin(phase * 1.17 + impulse.phase * 0.7 + 0.8) * amplitude * 0.72;
    }
    return { x: Math.max(-4, Math.min(4, x)), y: Math.max(-4, Math.min(4, y)) };
  }
}
