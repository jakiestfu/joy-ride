import type { FluidQuality } from './fluid-config';

const levels: readonly FluidQuality[] = ['low', 'medium', 'high'];
/** The goal is 60 FPS on any display, so the budget is one 60 Hz frame. */
const budgetMs = 1000 / 60;
const missWindowMs = 2000;
/** Missed frames within the window that indicate sustained overload, not a hitch. */
const missesToStepDown = 8;
const changeCooldownMs = 2000;
const firstStepUpMs = 10_000;
const maxStepUpMs = 120_000;
/** A step down this soon after a step up means the higher level does not fit. */
const failedStepUpMs = 5000;

/**
 * Lowers smoke, fire, and ghost quality below the configured level while frames are
 * being missed and the main thread is not the cause, then restores it after sustained
 * healthy frames. Fluid passes on fast GPUs are dominated by per-pass overhead, so the
 * governor does not engage there. On fill-bound integrated GPUs one level roughly
 * halves fluid GPU time (docs/performance/architecture-evaluation.md).
 */
export class FluidQualityGovernor {
  private cap = levels.length - 1;
  private misses: number[] = [];
  private lastTime: number | null = null;
  private lastChange = -Infinity;
  private lastStepUp = -Infinity;
  private stepUpDelay = firstStepUpMs;

  /** The highest level the governor currently allows. */
  get limit(): FluidQuality {
    return levels[this.cap];
  }

  /** Effective quality for a configured level. */
  apply(quality: FluidQuality): FluidQuality {
    return levels[Math.min(levels.indexOf(quality), this.cap)];
  }

  /**
   * Record one presented frame. `workMs` is main-thread time spent on the frame;
   * `fluidActive` says whether any fluid field is running. Returns true when the
   * limit changed.
   */
  sample(time: number, workMs: number, fluidActive: boolean, configured: FluidQuality): boolean {
    const previous = this.lastTime;
    this.lastTime = time;
    if (previous === null) return false;
    const interval = time - previous;
    // Hidden tabs and debugger pauses say nothing about rendering cost.
    if (!(interval > 0) || interval > 250) return false;
    // A steady 30 FPS counts even though its intervals are even; a 120 Hz display
    // presenting at 60 does not. Only GPU or compositor overload is the governor's to
    // fix: frames whose main-thread work used the budget are left alone.
    if (interval > budgetMs * 1.5 && workMs < budgetMs * 0.8 && fluidActive) this.misses.push(time);
    while (this.misses.length && time - this.misses[0] > missWindowMs) this.misses.shift();
    if (time - this.lastChange < changeCooldownMs) return false;
    const ceiling = levels.indexOf(configured);
    if (this.misses.length >= missesToStepDown && Math.min(this.cap, ceiling) > 0) {
      if (time - this.lastStepUp < failedStepUpMs)
        this.stepUpDelay = Math.min(maxStepUpMs, this.stepUpDelay * 2);
      this.cap = Math.min(this.cap, ceiling) - 1;
      this.changed(time);
      return true;
    }
    if (
      fluidActive &&
      this.cap < ceiling &&
      !this.misses.length &&
      time - this.lastChange >= this.stepUpDelay
    ) {
      this.cap++;
      this.lastStepUp = time;
      this.changed(time);
      return true;
    }
    return false;
  }

  /** Checkpoints keep the limit: fluid fields were captured at the governed size. */
  restoreLimit(limit?: FluidQuality) {
    // Checkpoints from before the governor have no limit.
    this.cap = limit ? Math.max(0, levels.indexOf(limit)) : levels.length - 1;
    this.misses = [];
    this.lastTime = null;
  }

  reset() {
    this.cap = levels.length - 1;
    this.misses = [];
    this.lastTime = null;
    this.lastChange = this.lastStepUp = -Infinity;
    this.stepUpDelay = firstStepUpMs;
  }

  private changed(time: number) {
    this.lastChange = time;
    this.misses = [];
  }
}
