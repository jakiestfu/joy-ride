import { invalidatePageScroll } from '../rendering/scene/page-scroll';

/** Wall time one frame may spend catching up physics before dropping the backlog. */
const catchUpBudgetMs = 10;

/** A fixed 120 Hz real-time update clock with one presentation per animation frame.
 * Slow motion shrinks game time per update; it never reduces the update frequency.
 * When steps are slower than real time, extra catch-up steps would make the next
 * frame slower still. After two steps the loop stops at a wall-time budget and drops
 * the backlog, so an overloaded device slows the simulation instead of the display. */
export class GameLoop {
  private frameId = 0;
  private running = false;
  private lastTime: number | null = null;
  private accumulator = 0;
  private failure: { error: unknown } | null = null;

  constructor(
    private readonly active: () => boolean,
    private readonly step: (seconds: number) => void,
    private readonly render: (time: number, elapsedSeconds: number) => void,
    readonly stepSeconds = 1 / 120,
    readonly maxSteps = 12,
    private readonly onError: (error: unknown) => void = (error) =>
      console.error('Joy Ride stopped after a runtime failure.', error),
    private readonly simulationElapsed: (realSeconds: number) => number = (seconds) => seconds,
  ) {}

  get status(): 'running' | 'stopped' | 'failed' {
    return this.failure ? 'failed' : this.running ? 'running' : 'stopped';
  }

  get error(): unknown {
    return this.failure?.error;
  }

  reset() {
    this.lastTime = null;
    this.accumulator = 0;
  }

  /** Public for deterministic tests; the RAF scheduler calls the same path. */
  advance(time: number) {
    invalidatePageScroll();
    const realElapsed = this.lastTime === null ? 0 : Math.max(0, (time - this.lastTime) / 1000);
    const elapsed = Math.min(realElapsed, 0.1);
    this.lastTime = time;
    if (this.active()) {
      // Consume dropped wall time for ramps without replaying a physics backlog.
      if (realElapsed > elapsed) this.simulationElapsed(realElapsed - elapsed);
      this.simulationElapsed(0);
      // Schedule in real time. Even at 0.01×, physics and input still update 120 times/sec.
      this.accumulator += elapsed;
      let count = 0;
      const tolerance = this.stepSeconds * 1e-9;
      const started = performance.now();
      while (this.accumulator + tolerance >= this.stepSeconds && count < this.maxSteps) {
        this.step(this.simulationElapsed(this.stepSeconds));
        this.accumulator = Math.max(0, this.accumulator - this.stepSeconds);
        count++;
        if (count >= 2 && performance.now() - started > catchUpBudgetMs) break;
      }
      if (this.accumulator + tolerance >= this.stepSeconds) {
        const dropped = this.accumulator - (this.accumulator % this.stepSeconds);
        this.simulationElapsed(dropped);
        this.accumulator -= dropped;
      }
    } else this.accumulator = 0;
    this.render(time, elapsed);
  }

  start() {
    if (this.running) return;
    this.failure = null;
    this.running = true;
    this.frameId = requestAnimationFrame(this.onFrame);
  }

  stop() {
    this.running = false;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    this.reset();
  }

  private onFrame = (time: number) => {
    this.frameId = 0;
    try {
      this.advance(time);
    } catch (error) {
      this.stop();
      this.failure = { error };
      this.onError(error);
      return;
    }
    if (this.running) this.frameId = requestAnimationFrame(this.onFrame);
  };
}
