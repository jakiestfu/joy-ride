export type EngagementStopDetail = Readonly<{
  /** Seconds of play, excluding the final inactivity timeout. */
  durationSeconds: number;
  reason: 'idle' | 'blur' | 'exit' | 'dispose';
}>;

const idleMs = 30_000;

/** Observes accepted user input only; never sends or persists analytics. */
export class Engagement {
  private startedAt: number | null = null;
  private lastActivity = 0;
  private blurred = false;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly emit: (
      event: 'engagement:start' | 'engagement:stop',
      detail: null | EngagementStopDetail,
    ) => void,
  ) {}

  activity = () => {
    if (this.disposed) return;
    const now = performance.now();
    // Background tabs may defer timers past the next input event.
    if (this.startedAt !== null && now - this.lastActivity >= idleMs) this.expire();
    if (this.disposed) return;
    this.lastActivity = now;
    this.blurred = false;
    if (this.startedAt === null) {
      this.startedAt = now;
      this.emit('engagement:start', null);
    }
    if (!this.disposed && this.startedAt !== null && this.timer === undefined)
      this.timer = setTimeout(this.expire, idleMs);
  };

  blur() {
    if (this.startedAt === null || this.blurred) return;
    const now = performance.now();
    if (now - this.lastActivity >= idleMs) {
      this.expire();
      return;
    }
    this.lastActivity = now;
    this.blurred = true;
  }

  private expire = () => {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.startedAt === null) return;
    const remaining = idleMs - (performance.now() - this.lastActivity);
    if (remaining > 0) this.timer = setTimeout(this.expire, remaining);
    else this.stop(this.blurred ? 'blur' : 'idle', this.lastActivity);
  };

  stop(reason: EngagementStopDetail['reason'], endedAt = performance.now()) {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.startedAt === null) return;
    const end = endedAt - this.lastActivity >= idleMs ? this.lastActivity : endedAt;
    const durationSeconds = Math.max(0, (end - this.startedAt) / 1000);
    this.startedAt = null;
    this.emit('engagement:stop', Object.freeze({ durationSeconds, reason }));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop('dispose');
  }
}
