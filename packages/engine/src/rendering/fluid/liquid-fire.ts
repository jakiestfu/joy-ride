import type { Vec2 } from '../../vehicle/simulation';
import { wetGraph, sampleWetGrid } from './wet-connectivity';

/** Coarse fuel cells share a full-resolution silhouette; no readback is needed while burning. */
export class LiquidFire {
  readonly size: number;
  readonly fuel: Float32Array;
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  readonly rates: Float32Array;
  readonly alpha: Uint8Array;
  private readonly baseAlpha: Uint8Array;
  private readonly light: Float32Array;
  private readonly pixelsByCell: (Uint32Array | undefined)[];
  revision = 0;
  complete = false;
  lit = false;
  constructor(
    readonly density: Float32Array,
    readonly resolution: number,
    readonly rect: { x: number; y: number; width: number; height: number },
    readonly lifetime: number,
    readonly spreadMps: number,
    readonly pixelsPerMeter: number,
  ) {
    const footprint = sampleWetGrid(density, resolution, rect);
    this.size = footprint.size;
    this.fuel = footprint.fuel;
    this.starts = new Float64Array(this.fuel.length).fill(Infinity);
    this.ends = new Float64Array(this.fuel.length).fill(Infinity);
    this.rates = new Float32Array(this.fuel.length);
    this.alpha = new Uint8Array(density.length);
    this.baseAlpha = new Uint8Array(density.length);
    this.light = new Float32Array(this.fuel.length);
    const pixels = Array.from({ length: this.fuel.length }, () => [] as number[]);
    for (let y = 0; y < resolution; y++)
      for (let x = 0; x < resolution; x++) {
        const index = y * resolution + x;
        if (density[index] <= 0.035) continue;
        this.baseAlpha[index] = Math.round(255 * Math.min(1, (density[index] - 0.035) / 0.12));
        pixels[Math.floor(y / 4) * this.size + Math.floor(x / 4)].push(index);
      }
    this.pixelsByCell = pixels.map((cell) => (cell.length ? Uint32Array.from(cell) : undefined));
  }
  point(index: number): Vec2 {
    return {
      x: this.rect.x + ((index % this.size) + 0.5) * this.spacing,
      y: this.rect.y + (Math.floor(index / this.size) + 0.5) * this.spacing,
    };
  }
  get spacing() {
    return this.rect.width / this.size;
  }
  get managedBytes() {
    const bytes = [
      this.density,
      this.fuel,
      this.starts,
      this.ends,
      this.rates,
      this.alpha,
      this.baseAlpha,
      this.light,
    ].reduce((sum, array) => sum + array.byteLength, 0);
    return bytes + this.pixelsByCell.reduce((sum, pixels) => sum + (pixels?.byteLength ?? 0), 0);
  }
  indexAt(point: Vec2) {
    const x = Math.floor((point.x - this.rect.x) / this.spacing);
    const y = Math.floor((point.y - this.rect.y) / this.spacing);
    return x < 0 || y < 0 || x >= this.size || y >= this.size ? -1 : y * this.size + x;
  }
  /** Re-sampling after new fuel is poured preserves the existing front and remaining lifetime. */
  inherit(previous: LiquidFire, time: number) {
    for (let i = 0; i < this.fuel.length; i++) {
      const old = previous.indexAt(this.point(i));
      if (old >= 0 && Number.isFinite(previous.starts[old]) && previous.ends[old] > time) {
        this.starts[i] = Math.max(time, previous.starts[old]);
        const remaining = Math.min(
          1,
          (previous.ends[old] - time) / Math.max(0.01, previous.ends[old] - previous.starts[old]),
        );
        const refueled = this.fuel[i] > previous.fuel[old] * remaining ** 2 + 0.05;
        this.ends[i] = refueled
          ? Math.max(previous.ends[old], time + this.lifetime)
          : previous.ends[old];
      }
    }
  }
  update(time: number, dt: number) {
    let active = false;
    const light = this.light;
    let lit = false;
    for (let i = 0; i < this.fuel.length; i++) {
      this.rates[i] = 0;
      const start = this.starts[i],
        end = this.ends[i];
      const previousLight = light[i];
      let nextLight = 0;
      if (Number.isFinite(start) && time >= start) {
        const duration = Math.max(0.01, end - start);
        const p0 = Math.max(0, Math.min(1, (time - dt - start) / duration));
        const p1 = Math.max(0, Math.min(1, (time - start) / duration));
        // The field applies rates as exponential decay. A fuel-loss fraction here
        // would leave exp(-1) of the oil at completion and repeatedly reignite it.
        const remaining0 = Math.max(0.000001, (1 - p0) ** 2);
        const remaining1 = Math.max(0.000001, (1 - p1) ** 2);
        this.rates[i] = Math.log(remaining0 / remaining1) / Math.max(dt, 0.0001);
        if (time < end) {
          active = true;
          nextLight =
            Math.min(1, (time - start) / 0.15) *
            Math.min(1, (end - time) / Math.min(2, duration * 0.3));
        }
      }
      light[i] = nextLight;
      if (previousLight <= 0 && nextLight <= 0) continue;
      const pixels = this.pixelsByCell[i];
      if (!pixels) continue;
      for (const pixel of pixels) {
        const alpha = Math.round(this.baseAlpha[pixel] * nextLight);
        this.alpha[pixel] = alpha;
        lit ||= alpha > 0;
      }
    }
    this.lit = lit;
    this.revision++;
    this.complete =
      this.starts.some(Number.isFinite) &&
      this.ends.every((end, i) => this.fuel[i] < 0.035 || end <= time);
    return active;
  }
}

/** Dijkstra propagation follows wet cells across patch seams, never a pool's bounding rectangle. */
export function igniteLiquidFire(
  fields: readonly LiquidFire[],
  point: Vec2,
  radius: number,
  time: number,
  additionalSources: readonly Vec2[] = [],
) {
  const { nodes, neighbors, nearby, cellSize } = wetGraph(fields);
  if (!nodes.length) return;
  const seeds = new Set<number>();
  for (const source of [point, ...additionalSources])
    for (const index of nearby(source, radius + cellSize)) {
      const node = nodes[index];
      if (
        Math.hypot(node.point.x - source.x, node.point.y - source.y) <=
        radius + node.field.spacing * 0.75
      )
        seeds.add(index);
    }
  const distances = new Float64Array(nodes.length).fill(Infinity);
  const heap: { index: number; time: number }[] = [];
  const push = (index: number, arrival: number) => {
    if (arrival >= distances[index]) return;
    distances[index] = arrival;
    let i = heap.length;
    heap.push({ index, time: arrival });
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent].time <= arrival) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = { index, time: arrival };
  };
  nodes.forEach((node, index) => {
    if (node.field.ends[node.i] <= time) return;
    if (seeds.has(index)) push(index, time);
    else if (Number.isFinite(node.field.starts[node.i]) && node.field.ends[node.i] > time)
      push(index, Math.max(time, node.field.starts[node.i]));
  });
  while (heap.length) {
    const current = heap[0],
      tail = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].time < heap[child].time) child++;
        if (heap[child].time >= tail.time) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = tail;
    }
    if (current.time !== distances[current.index]) continue;
    for (const { next, distance } of neighbors(current.index)) {
      const target = nodes[next];
      if (target.field.ends[target.i] <= time) continue;
      const arrival =
        current.time + distance / Math.max(1, target.field.pixelsPerMeter) / target.field.spreadMps;
      push(next, arrival);
    }
  }
  nodes.forEach((node, i) => {
    if (distances[i] >= node.field.starts[node.i]) return;
    node.field.starts[node.i] = distances[i];
    node.field.ends[node.i] = distances[i] + node.field.lifetime;
  });
}
