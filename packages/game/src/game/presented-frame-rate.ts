/** Counts actual presentation callbacks over wall time. Simulation steps do not count. */
export class PresentedFrameRate {
  private frameStart: number | null = null;
  private lastFrame: number | null = null;
  private frames = 0;
  private fps = 0;

  sample(time: number): number {
    if (!Number.isFinite(time)) return this.fps;
    if (
      this.frameStart === null ||
      this.lastFrame === null ||
      time - this.lastFrame > 1000 ||
      time <= this.lastFrame
    ) {
      this.frameStart = time;
      this.lastFrame = time;
      this.frames = 0;
      this.fps = 0;
      return this.fps;
    }

    this.frames++;
    this.lastFrame = time;
    const elapsed = time - this.frameStart;
    if (elapsed >= 500) {
      this.fps = (this.frames * 1000) / elapsed;
      this.frameStart = time;
      this.frames = 0;
    }
    return this.fps;
  }

  reset() {
    this.frameStart = null;
    this.lastFrame = null;
    this.frames = 0;
    this.fps = 0;
  }

  captureState() {
    return {
      frameStart: this.frameStart,
      lastFrame: this.lastFrame,
      frames: this.frames,
      fps: this.fps,
    };
  }

  restoreState(state: ReturnType<PresentedFrameRate['captureState']>) {
    this.frameStart = state.frameStart;
    this.lastFrame = state.lastFrame;
    this.frames = state.frames;
    this.fps = state.fps;
  }
}
