import { dot, minus, plus, times, v, type Vec2 } from '../../vehicle/simulation';
import { vehicleImageFootprint } from '../../vehicle/image-footprint';
import type { VehiclePreset } from '../../vehicle/presets';

export type MaskRect = { x: number; y: number; width: number; height: number };
export type MaskShape = {
  center: Vec2;
  forward: Vec2;
  side: Vec2;
  halfLength: number;
  halfWidth: number;
};
export type AlphaMask = { columns: number; rows: number; solid: Uint8Array };
export type VehicleMask = { alpha: AlphaMask; lengthM: number; widthM: number };

/** Axis-aligned bounds of the rotated painted silhouette in document pixels. */
export function maskDocumentBounds(mask: AlphaMask, shape: MaskShape): MaskRect {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  const lengthStep = (2 * shape.halfLength) / mask.columns;
  const widthStep = (2 * shape.halfWidth) / mask.rows;
  const pad = Math.max(lengthStep, widthStep) * 0.5;
  for (let row = 0; row < mask.rows; row++) {
    const across = (row + 0.5) * widthStep - shape.halfWidth;
    for (let column = 0; column < mask.columns; column++) {
      if (!mask.solid[row * mask.columns + column]) continue;
      const along = (column + 0.5) * lengthStep - shape.halfLength;
      const x = shape.center.x + shape.forward.x * along + shape.side.x * across;
      const y = shape.center.y + shape.forward.y * along + shape.side.y * across;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return Number.isFinite(left)
    ? { x: left - pad, y: top - pad, width: right - left + pad * 2, height: bottom - top + pad * 2 }
    : { x: shape.center.x, y: shape.center.y, width: 0, height: 0 };
}

/** The painted pixel farthest toward a wall, used as an effect contact point. */
export function maskSupportPoint(mask: AlphaMask, shape: MaskShape, direction: Vec2): Vec2 {
  let best = -Infinity;
  let contact = shape.center;
  for (let row = 0; row < mask.rows; row++) {
    const across = ((2 * (row + 0.5)) / mask.rows - 1) * shape.halfWidth;
    for (let column = 0; column < mask.columns; column++) {
      if (!mask.solid[row * mask.columns + column]) continue;
      const along = ((2 * (column + 0.5)) / mask.columns - 1) * shape.halfLength;
      const point = plus(
        shape.center,
        plus(times(shape.forward, along), times(shape.side, across)),
      );
      const projection = dot(point, direction);
      if (projection > best) {
        best = projection;
        contact = point;
      }
    }
  }
  return { ...contact };
}

const boundaryPixel = (mask: AlphaMask, column: number, row: number) => {
  const { columns, rows, solid } = mask;
  const index = row * columns + column;
  return (
    !!solid[index] &&
    (column === 0 ||
      column === columns - 1 ||
      row === 0 ||
      row === rows - 1 ||
      !solid[index - 1] ||
      !solid[index + 1] ||
      !solid[index - columns] ||
      !solid[index + columns])
  );
};

/** Closest silhouette edge to a solid object's surface, including small corners. */
export function maskContactPoint(mask: AlphaMask, shape: MaskShape, rect: MaskRect): Vec2 {
  let best = Infinity;
  let contact = shape.center;
  for (let row = 0; row < mask.rows; row++) {
    const across = ((2 * (row + 0.5)) / mask.rows - 1) * shape.halfWidth;
    for (let column = 0; column < mask.columns; column++) {
      if (!boundaryPixel(mask, column, row)) continue;
      const along = ((2 * (column + 0.5)) / mask.columns - 1) * shape.halfLength;
      const point = plus(
        shape.center,
        plus(times(shape.forward, along), times(shape.side, across)),
      );
      const dx = Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width);
      const dy = Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height);
      const distanceSquared =
        dx * dx +
        dy * dy +
        (dx || dy
          ? 0
          : Math.min(
              point.x - rect.x,
              rect.x + rect.width - point.x,
              point.y - rect.y,
              rect.y + rect.height - point.y,
            ) ** 2);
      if (distanceSquared < best) {
        best = distanceSquared;
        contact = point;
      }
    }
  }
  return { ...contact };
}

/** Whether a document point lands on the painted silhouette. */
export function maskContainsPoint(mask: AlphaMask, shape: MaskShape, point: Vec2): boolean {
  const delta = minus(point, shape.center);
  const along = dot(delta, shape.forward) / shape.halfLength;
  const across = dot(delta, shape.side) / shape.halfWidth;
  const column = Math.floor(((along + 1) * mask.columns) / 2);
  const row = Math.floor(((across + 1) * mask.rows) / 2);
  return (
    column >= 0 &&
    column < mask.columns &&
    row >= 0 &&
    row < mask.rows &&
    !!mask.solid[row * mask.columns + column]
  );
}

/** Area coverage of a transformed object by the visible vehicle silhouette.
 * Sample the object's local area, so rotation/skew and camera scale do not inflate it.
 * A bounded grid keeps contact work independent of sprite resolution and element size.
 */
export function maskBoxCoverage(
  mask: AlphaMask,
  shape: MaskShape,
  box: { center: Vec2; halfX: Vec2; halfY: Vec2 },
): number {
  if (
    shape.halfLength <= 0 ||
    shape.halfWidth <= 0 ||
    Math.abs(box.halfX.x * box.halfY.y - box.halfX.y * box.halfY.x) < 0.0001
  )
    return 0;
  const samples = 16;
  let covered = 0;
  for (let row = 0; row < samples; row++) {
    const y = (2 * (row + 0.5)) / samples - 1;
    for (let column = 0; column < samples; column++) {
      const x = (2 * (column + 0.5)) / samples - 1;
      if (
        maskContainsPoint(mask, shape, {
          x: box.center.x + box.halfX.x * x + box.halfY.x * y,
          y: box.center.y + box.halfX.y * x + box.halfY.y * y,
        })
      )
        covered++;
    }
  }
  return covered / (samples * samples);
}

/** Outward normal at a painted point, sampled from neighboring alpha pixels. */
export function maskSurfaceNormal(mask: AlphaMask, shape: MaskShape, point: Vec2): Vec2 {
  const dx = (shape.halfLength * 2) / mask.columns;
  const dy = (shape.halfWidth * 2) / mask.rows;
  const forward = shape.forward,
    side = shape.side;
  const x =
    Number(maskContainsPoint(mask, shape, plus(point, times(forward, -dx)))) -
    Number(maskContainsPoint(mask, shape, plus(point, times(forward, dx))));
  const y =
    Number(maskContainsPoint(mask, shape, plus(point, times(side, -dy)))) -
    Number(maskContainsPoint(mask, shape, plus(point, times(side, dy))));
  const normal = plus(times(forward, x), times(side, y));
  const length = Math.hypot(normal.x, normal.y);
  if (length > 0.001) return times(normal, 1 / length);
  const radial = minus(point, shape.center);
  const fallback = plus(
    times(forward, dot(radial, forward) / Math.max(dx, shape.halfLength)),
    times(side, dot(radial, side) / Math.max(dy, shape.halfWidth)),
  );
  const fallbackLength = Math.hypot(fallback.x, fallback.y);
  return fallbackLength > 0.001 ? times(fallback, 1 / fallbackLength) : { ...forward };
}

/** Test the painted pixels against a document rectangle at the car's rotation. */
export function maskOverlapsRect(mask: AlphaMask, shape: MaskShape, rect: MaskRect): boolean {
  if (rect.width <= 0 || rect.height <= 0 || shape.halfLength <= 0 || shape.halfWidth <= 0)
    return false;
  const corners = [
    v(rect.x, rect.y),
    v(rect.x + rect.width, rect.y),
    v(rect.x, rect.y + rect.height),
    v(rect.x + rect.width, rect.y + rect.height),
  ];
  const local = corners.map((point) => {
    const delta = minus(point, shape.center);
    return v(dot(delta, shape.forward), dot(delta, shape.side));
  });
  const columns = mask.columns,
    rows = mask.rows;
  const index = (metres: number, halfSize: number, count: number) =>
    Math.floor(((metres / halfSize + 1) * count) / 2);
  const left = Math.max(
    0,
    index(Math.min(...local.map((p) => p.x)), shape.halfLength, columns) - 1,
  );
  const right = Math.min(
    columns - 1,
    index(Math.max(...local.map((p) => p.x)), shape.halfLength, columns) + 1,
  );
  const top = Math.max(0, index(Math.min(...local.map((p) => p.y)), shape.halfWidth, rows) - 1);
  const bottom = Math.min(
    rows - 1,
    index(Math.max(...local.map((p) => p.y)), shape.halfWidth, rows) + 1,
  );
  if (left > right || top > bottom) return false;
  const epsilon = Math.min(1, Math.max(shape.halfLength / columns, shape.halfWidth / rows));
  for (let row = top; row <= bottom; row++)
    for (let column = left; column <= right; column++) {
      if (!mask.solid[row * columns + column]) continue;
      const along = ((2 * (column + 0.5)) / columns - 1) * shape.halfLength;
      const across = ((2 * (row + 0.5)) / rows - 1) * shape.halfWidth;
      const x = shape.center.x + shape.forward.x * along + shape.side.x * across;
      const y = shape.center.y + shape.forward.y * along + shape.side.y * across;
      if (
        x >= rect.x - epsilon &&
        x <= rect.x + rect.width + epsilon &&
        y >= rect.y - epsilon &&
        y <= rect.y + rect.height + epsilon
      )
        return true;
    }
  return false;
}

/** Find the first non-overlapping point along a collision normal. */
export function maskSeparation(
  mask: AlphaMask,
  shape: MaskShape,
  rect: MaskRect,
  normal: Vec2,
  maximum: number,
): number {
  if (!maskOverlapsRect(mask, shape, rect)) return 0;
  let low = 0,
    high = Math.max(1, maximum);
  for (
    let attempt = 0;
    attempt < 3 &&
    maskOverlapsRect(mask, { ...shape, center: plus(shape.center, times(normal, high)) }, rect);
    attempt++
  )
    high *= 2;
  for (let iteration = 0; iteration < 10; iteration++) {
    const midpoint = (low + high) / 2;
    const shifted = { ...shape, center: plus(shape.center, times(normal, midpoint)) };
    if (maskOverlapsRect(mask, shifted, rect)) low = midpoint;
    else high = midpoint;
  }
  return high + 0.25;
}

type RasterSource = AlphaMask & { imageWidth: number; imageHeight: number };

/** Lazily loads cutout alpha once per image. Geometry stays tied to the rendered sprite. */
export class VehicleMasks {
  private loaded = new Map<string, RasterSource>();
  private pending = new Set<string>();
  private failed = new Set<string>();
  private fallback = new Map<string, AlphaMask>();
  private keys = new WeakMap<VehiclePreset, string>();
  private assembled = new WeakMap<VehiclePreset, VehicleMask>();

  forPreset(preset: VehiclePreset): VehicleMask {
    const cached = this.assembled.get(preset);
    if (cached) return cached;
    const source = preset.image?.src;
    if (source) {
      let key = this.keys.get(preset);
      if (!key) {
        key = `${source}|${JSON.stringify(preset.image?.crop ?? null)}`;
        this.keys.set(preset, key);
      }
      const raster = this.loaded.get(key);
      if (raster) {
        const footprint = vehicleImageFootprint(preset, raster.imageWidth, raster.imageHeight);
        const mask = { alpha: raster, lengthM: footprint.lengthM, widthM: footprint.widthM };
        this.assembled.set(preset, mask);
        return mask;
      }
      if (!this.pending.has(key) && !this.failed.has(key)) this.load(key, source, preset);
    }
    // Collision geometry stays rectangular until the image's alpha mask is available.
    const key = `${preset.geometry.lengthM}:${preset.geometry.widthM}`;
    let alpha = this.fallback.get(key);
    if (!alpha) {
      const columns = 96,
        rows = 48;
      alpha = { columns, rows, solid: new Uint8Array(columns * rows).fill(1) };
      this.fallback.set(key, alpha);
    }
    const mask = { alpha, lengthM: preset.geometry.lengthM, widthM: preset.geometry.widthM };
    if (!source || this.failed.has(this.keys.get(preset) ?? '')) this.assembled.set(preset, mask);
    return mask;
  }

  private load(key: string, source: string, preset: VehiclePreset) {
    this.pending.add(key);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = async () => {
      try {
        // WebKit can finish loading before its pixels are ready for canvas readback.
        await image.decode?.();
        const footprint = vehicleImageFootprint(preset, image.naturalWidth, image.naturalHeight);
        const columns = 128;
        const rows = Math.max(
          24,
          Math.round((columns * footprint.source.height) / footprint.source.width),
        );
        const canvas = document.createElement('canvas');
        canvas.width = columns;
        canvas.height = rows;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('No 2D canvas for vehicle alpha mask');
        context.drawImage(
          image,
          footprint.source.x,
          footprint.source.y,
          footprint.source.width,
          footprint.source.height,
          0,
          0,
          columns,
          rows,
        );
        const pixels = context.getImageData(0, 0, columns, rows).data;
        const solid = new Uint8Array(columns * rows);
        for (let index = 0; index < solid.length; index++)
          solid[index] = pixels[index * 4 + 3] >= 96 ? 1 : 0;
        // An empty readback must not permanently remove collision and pointer hits.
        if (!solid.some((pixel) => pixel !== 0)) throw new Error('Empty vehicle alpha mask');
        this.loaded.set(key, {
          columns,
          rows,
          solid,
          imageWidth: image.naturalWidth,
          imageHeight: image.naturalHeight,
        });
      } catch {
        // Undecodable, empty, or cross-origin alpha can still have visible artwork.
        // Keep the preset geometry when a usable silhouette cannot be read.
        this.failed.add(key);
      } finally {
        this.pending.delete(key);
      }
    };
    image.onerror = () => {
      this.pending.delete(key);
      this.failed.add(key);
    };
    image.src = source;
  }
}
