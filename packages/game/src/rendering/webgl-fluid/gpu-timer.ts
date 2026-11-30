type GpuSamples = Record<string, { count: number; ms: number; max: number; samples: number[] }>;

type TimerExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

type PendingQuery = {
  query: WebGLQuery;
  label: string;
  target: GpuSamples;
};

/** Optional, asynchronous GPU timings. Results arrive a few frames after the measured work. */
export class GpuTimer {
  private readonly extension: TimerExtension | null;
  private readonly pending: PendingQuery[] = [];
  private active: PendingQuery | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  begin(label: string) {
    this.poll();
    if (this.active || this.pending.length >= 64 || !this.extension) return;
    const target = (window as typeof window & { __driveGpu?: GpuSamples }).__driveGpu;
    if (!target) return;
    const query = this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(this.extension.TIME_ELAPSED_EXT, query);
    this.active = { query, label, target };
  }

  end() {
    if (!this.active || !this.extension) return;
    this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  get supported() {
    return Boolean(this.extension);
  }

  poll() {
    if (!this.extension || !this.pending.length) return;
    if (this.gl.getParameter(this.extension.GPU_DISJOINT_EXT)) {
      for (const { query } of this.pending) this.gl.deleteQuery(query);
      this.pending.length = 0;
      return;
    }
    while (this.pending.length) {
      const entry = this.pending[0];
      if (!this.gl.getQueryParameter(entry.query, this.gl.QUERY_RESULT_AVAILABLE)) break;
      const ms = Number(this.gl.getQueryParameter(entry.query, this.gl.QUERY_RESULT)) / 1e6;
      this.gl.deleteQuery(entry.query);
      this.pending.shift();
      const timing = (entry.target[entry.label] ??= { count: 0, ms: 0, max: 0, samples: [] });
      timing.count++;
      timing.ms += ms;
      timing.max = Math.max(timing.max, ms);
      if (timing.samples.length === 2048) timing.samples.shift();
      timing.samples.push(ms);
    }
  }

  dispose() {
    if (this.active && this.extension) this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
    if (this.active) this.gl.deleteQuery(this.active.query);
    for (const { query } of this.pending) this.gl.deleteQuery(query);
    this.active = null;
    this.pending.length = 0;
  }
}
