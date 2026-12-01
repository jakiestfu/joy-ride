import { dot, magnitude, minus, plus, times, v, type Vec2 } from '../../vehicle/simulation';
import type { MaskShape, VehicleMask } from './vehicle-mask';
import type { vehicleImageFootprint } from '../../vehicle/image-footprint';
import { cloneState } from '../../state/clone-state';

type Dent = {
  center: Vec2;
  inward: Vec2;
  depthM: number;
  radiusAlongM: number;
  radiusAcrossM: number;
};
type Footprint = ReturnType<typeof vehicleImageFootprint>;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Persistent, local-space panel dents shared by the painted sprite and collision mask. */
export class VehicleDamage {
  private dents: Dent[] = [];
  private revision = 0;
  private enabled = false;
  private maxDepthM = 0;
  private maskCache = new WeakMap<VehicleMask, { revision: number; value: VehicleMask }>();
  private spriteCache: {
    image: HTMLImageElement;
    key: string;
    revision: number;
    canvas: HTMLCanvasElement;
  } | null = null;

  captureState() {
    return cloneState({
      dents: this.dents,
      revision: this.revision,
      enabled: this.enabled,
      maxDepthM: this.maxDepthM,
    });
  }

  restoreState(state: ReturnType<VehicleDamage['captureState']>) {
    const restored = cloneState(state);
    this.dents = restored.dents;
    this.revision = restored.revision;
    this.enabled = restored.enabled;
    this.maxDepthM = restored.maxDepthM;
    this.maskCache = new WeakMap();
    this.spriteCache = null;
  }

  get hasDamage() {
    return this.enabled && this.dents.length > 0;
  }
  get geometryRevision() {
    return this.revision;
  }
  setEnabled(enabled: boolean) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) this.reset();
  }
  reset() {
    this.dents = [];
    this.maxDepthM = 0;
    this.revision++;
    this.spriteCache = null;
  }

  /** The wall normal points into the vehicle; depth caps at 8 CSS pixels. */
  hit(
    point: Vec2,
    inward: Vec2,
    shape: MaskShape,
    speedMps: number,
    pixelsPerMeter: number,
  ): boolean {
    if (!this.enabled || speedMps <= 2.5 || !Number.isFinite(speedMps)) return false;
    const scale = Math.max(1, pixelsPerMeter);
    const fromCenter = minus(point, shape.center);
    const center = v(dot(fromCenter, shape.forward) / scale, dot(fromCenter, shape.side) / scale);
    const localInward = v(dot(inward, shape.forward), dot(inward, shape.side));
    const directionLength = magnitude(localInward);
    if (directionLength < 0.001) return false;
    const strength = clamp((speedMps - 2.5) / 17.5, 0, 1) ** 1.5;
    this.maxDepthM = Math.min(0.25, 8 / scale);
    this.dents.push({
      center,
      inward: times(localInward, 1 / directionLength),
      depthM: this.maxDepthM * strength,
      radiusAlongM: 0.65 + strength * 0.5,
      radiusAcrossM: 0.55 + strength * 0.55,
    });
    if (this.dents.length > 12) this.dents.shift();
    this.revision++;
    this.spriteCache = null;
    return true;
  }

  /** Deform an unrotated, metre-space point on the vehicle. */
  point(point: Vec2): Vec2 {
    if (!this.hasDamage) return point;
    let offset = v();
    for (const dent of this.dents) {
      const dx = (point.x - dent.center.x) / dent.radiusAlongM;
      const dy = (point.y - dent.center.y) / dent.radiusAcrossM;
      const distance = Math.hypot(dx, dy);
      if (distance >= 1) continue;
      const weight = (1 - distance * distance) ** 2;
      offset = plus(offset, times(dent.inward, dent.depthM * weight));
    }
    const length = magnitude(offset);
    if (length > this.maxDepthM) offset = times(offset, this.maxDepthM / length);
    return plus(point, offset);
  }

  maskFor(base: VehicleMask): VehicleMask {
    if (!this.hasDamage) return base;
    const cached = this.maskCache.get(base);
    if (cached?.revision === this.revision) return cached.value;
    const { columns, rows, solid } = base.alpha;
    const warped = new Uint8Array(solid.length);
    const dx = base.lengthM / columns,
      dy = base.widthM / rows;
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const target = v(
          (column + 0.5) * dx - base.lengthM / 2,
          (row + 0.5) * dy - base.widthM / 2,
        );
        let source = target;
        for (let iteration = 0; iteration < 5; iteration++)
          source = plus(source, minus(target, this.point(source)));
        const x = Math.floor((source.x / base.lengthM + 0.5) * columns);
        const y = Math.floor((source.y / base.widthM + 0.5) * rows);
        if (x >= 0 && x < columns && y >= 0 && y < rows)
          warped[row * columns + column] = solid[y * columns + x];
      }
    const value = { ...base, alpha: { columns, rows, solid: warped } };
    this.maskCache.set(base, { revision: this.revision, value });
    return value;
  }

  /** Rasterize a triangular texture mesh only when a dent changes. */
  spriteFor(image: HTMLImageElement, footprint: Footprint): HTMLCanvasElement | null {
    if (!this.hasDamage) return null;
    const key =
      `${footprint.source.x}:${footprint.source.y}:${footprint.source.width}:` +
      `${footprint.source.height}:${footprint.lengthM}:${footprint.widthM}`;
    if (
      this.spriteCache?.image === image &&
      this.spriteCache.key === key &&
      this.spriteCache.revision === this.revision
    )
      return this.spriteCache.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(footprint.source.width));
    canvas.height = Math.max(1, Math.round(footprint.source.height));
    const context = canvas.getContext('2d');
    if (!context) return null;
    const deform = (point: Vec2) => {
      const physical = v(
        (point.x / canvas.width - 0.5) * footprint.lengthM,
        (point.y / canvas.height - 0.5) * footprint.widthM,
      );
      const moved = this.point(physical);
      return v(
        (moved.x / footprint.lengthM + 0.5) * canvas.width,
        (moved.y / footprint.widthM + 0.5) * canvas.height,
      );
    };
    const columns = 20,
      rows = 10;
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const x0 = (column * canvas.width) / columns;
        const x1 = ((column + 1) * canvas.width) / columns;
        const y0 = (row * canvas.height) / rows;
        const y1 = ((row + 1) * canvas.height) / rows;
        const a = v(x0, y0),
          b = v(x1, y0),
          c = v(x0, y1),
          d = v(x1, y1);
        this.drawTriangle(context, image, footprint, [a, b, c], [deform(a), deform(b), deform(c)]);
        this.drawTriangle(context, image, footprint, [d, c, b], [deform(d), deform(c), deform(b)]);
      }
    this.spriteCache = { image, key, revision: this.revision, canvas };
    return canvas;
  }

  private drawTriangle(
    ctx: CanvasRenderingContext2D,
    image: HTMLImageElement,
    footprint: Footprint,
    source: Vec2[],
    target: Vec2[],
  ) {
    const [s0, s1, s2] = source,
      [d0, d1, d2] = target;
    const sx1 = s1.x - s0.x,
      sy1 = s1.y - s0.y;
    const sx2 = s2.x - s0.x,
      sy2 = s2.y - s0.y;
    const determinant = sx1 * sy2 - sx2 * sy1;
    if (Math.abs(determinant) < 0.0001) return;
    const dx1 = d1.x - d0.x,
      dy1 = d1.y - d0.y;
    const dx2 = d2.x - d0.x,
      dy2 = d2.y - d0.y;
    const a = (dx1 * sy2 - dx2 * sy1) / determinant;
    const b = (dy1 * sy2 - dy2 * sy1) / determinant;
    const c = (dx2 * sx1 - dx1 * sx2) / determinant;
    const d = (dy2 * sx1 - dy1 * sx2) / determinant;
    const e = d0.x - a * s0.x - c * s0.y;
    const f = d0.y - b * s0.x - d * s0.y;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(d0.x, d0.y);
    ctx.lineTo(d1.x, d1.y);
    ctx.lineTo(d2.x, d2.y);
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(
      image,
      footprint.source.x,
      footprint.source.y,
      footprint.source.width,
      footprint.source.height,
      0,
      0,
      ctx.canvas.width,
      ctx.canvas.height,
    );
    ctx.restore();
  }
}
