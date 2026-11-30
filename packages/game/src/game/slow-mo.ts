/** Named easing functions shared by the speed and camera ramps. */
export type SlowMoCurve = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';
export type SlowMoOptions = {
  /** Simulation seconds per real second. Greater than zero, at most one. */
  speedFactor: number;
  /** Real milliseconds for either entering or exiting. Zero switches immediately. */
  rampMs: number;
  /** Camera multiplier. Zero disables extra zoom; 1.1 zooms in ten percent. */
  zoomFactor: number;
  curve: SlowMoCurve;
};
const defaults: Readonly<SlowMoOptions> = Object.freeze({
  speedFactor: 0.5,
  rampMs: 300,
  zoomFactor: 0,
  curve: 'ease-in-out',
});
const curves = {
  linear: (t: number) => t,
  'ease-in': (t: number) => t * t,
  'ease-out': (t: number) => t * (2 - t),
  'ease-in-out': (t: number) => t * t * (3 - 2 * t),
};
const integrals = {
  linear: (t: number) => (t * t) / 2,
  'ease-in': (t: number) => (t * t * t) / 3,
  'ease-out': (t: number) => t * t - (t * t * t) / 3,
  'ease-in-out': (t: number) => t * t * t - (t * t * t * t) / 2,
};
export type SlowMoState = {
  options: SlowMoOptions;
  active: boolean;
  speed: number;
  zoom: number;
  fromSpeed: number;
  fromZoom: number;
  elapsed: number;
};
/** Host-owned presentation clock. advance consumes REAL seconds and returns simulation seconds.
 * Updates retain their real-time cadence with smaller game-time steps; exclude pause/hidden time. */
export class SlowMo {
  private settings = { ...defaults };
  private enabled = false;
  private speed = 1;
  private zoom = 1;
  private fromSpeed = 1;
  private fromZoom = 1;
  private elapsed = 0;
  constructor(options: Partial<SlowMoOptions> = {}) {
    this.configure(options);
  }
  get options(): Readonly<SlowMoOptions> {
    return { ...this.settings };
  }
  get active() {
    return this.enabled;
  }
  get speedFactor() {
    return this.speed;
  }
  get zoomFactor() {
    return this.zoom;
  }
  configure(options: Partial<SlowMoOptions>) {
    const next = { ...this.settings, ...options };
    if (!Number.isFinite(next.speedFactor) || next.speedFactor <= 0 || next.speedFactor > 1)
      throw new RangeError('Slow-mo speedFactor must be greater than zero and at most one.');
    if (!Number.isFinite(next.rampMs) || next.rampMs < 0)
      throw new RangeError('Slow-mo rampMs must be a nonnegative number.');
    if (!Number.isFinite(next.zoomFactor) || next.zoomFactor < 0 || next.zoomFactor > 4)
      throw new RangeError('Slow-mo zoomFactor must be between 0 and 4.');
    if (!Object.hasOwn(curves, next.curve)) throw new TypeError('Unknown slow-mo curve.');
    this.settings = next;
    this.beginRamp();
  }
  setActive(active: boolean) {
    if (this.enabled === active) return;
    this.enabled = active;
    this.beginRamp();
  }
  start() {
    this.setActive(true);
  }
  stop() {
    this.setActive(false);
  }
  private beginRamp() {
    this.fromSpeed = this.speed;
    this.fromZoom = this.zoom;
    this.elapsed = 0;
    if (!this.settings.rampMs) this.advance(0);
  }
  advance(realSeconds: number) {
    if (!Number.isFinite(realSeconds) || realSeconds < 0)
      throw new RangeError('Slow-mo elapsed time must be a nonnegative number.');
    const targetSpeed = this.enabled ? this.settings.speedFactor : 1;
    const targetZoom = this.enabled ? this.settings.zoomFactor || 1 : 1;
    const duration = this.settings.rampMs / 1000;
    if (!duration || this.elapsed >= duration) {
      this.speed = targetSpeed;
      this.zoom = targetZoom;
      return realSeconds * targetSpeed;
    }
    const from = this.elapsed / duration;
    const rampSeconds = Math.min(realSeconds, duration - this.elapsed);
    this.elapsed += rampSeconds;
    const to = Math.min(1, this.elapsed / duration);
    const amount = curves[this.settings.curve](to);
    this.speed = this.fromSpeed + (targetSpeed - this.fromSpeed) * amount;
    this.zoom = this.fromZoom + (targetZoom - this.fromZoom) * amount;
    const area = integrals[this.settings.curve](to) - integrals[this.settings.curve](from);
    return (
      rampSeconds * this.fromSpeed +
      duration * (targetSpeed - this.fromSpeed) * area +
      (realSeconds - rampSeconds) * targetSpeed
    );
  }
  reset() {
    this.enabled = false;
    this.speed = this.zoom = this.fromSpeed = this.fromZoom = 1;
    this.elapsed = 0;
  }
  captureState(): SlowMoState {
    return {
      options: { ...this.settings },
      active: this.enabled,
      speed: this.speed,
      zoom: this.zoom,
      fromSpeed: this.fromSpeed,
      fromZoom: this.fromZoom,
      elapsed: this.elapsed,
    };
  }
  restoreState(state: SlowMoState) {
    this.settings = { ...state.options };
    this.enabled = state.active;
    this.speed = state.speed;
    this.zoom = state.zoom;
    this.fromSpeed = state.fromSpeed;
    this.fromZoom = state.fromZoom;
    this.elapsed = state.elapsed;
  }
}
