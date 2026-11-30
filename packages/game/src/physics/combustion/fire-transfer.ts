import type { Vec2 } from '../../vehicle/simulation';
import type { Rect } from '../artwork/artwork-types';
import type { FlamethrowerProfile } from '../../vehicle/presets';

export type FireBehavior = Pick<
  Required<FlamethrowerProfile>,
  'ignitionSeconds' | 'spreadSeconds' | 'spreadRadiusPx' | 'burnSeconds' | 'smokePerSecond'
>;

export function fireBehavior(profile: FireBehavior): FireBehavior {
  const { ignitionSeconds, spreadSeconds, spreadRadiusPx, burnSeconds, smokePerSecond } = profile;
  return { ignitionSeconds, spreadSeconds, spreadRadiusPx, burnSeconds, smokePerSecond };
}

/** A burning point that can ignite another material at the edge of its footprint. */
export type FireSource = {
  point: Vec2;
  radiusPx: number;
  /** Outgoing propagation time; receivers own their ignition threshold. */
  spreadSeconds?: number;
  profile?: FireBehavior;
  bounds?: Rect;
  mask?: {
    alpha: Uint8Array;
    pixelWidth: number;
    pixelHeight: number;
    origin: Vec2;
    frontRadius: number;
  };
};

/** Copy extension-owned contact data before any receiver can advance its own state. */
export function snapshotFireSource(source: FireSource): FireSource {
  const finite = (...values: number[]) => values.every(Number.isFinite);
  if (
    !source ||
    !finite(source.point?.x, source.point?.y, source.radiusPx) ||
    source.radiusPx < 0 ||
    (source.spreadSeconds !== undefined &&
      (!finite(source.spreadSeconds) || source.spreadSeconds < 0)) ||
    (source.mask &&
      (!source.bounds ||
        !(source.mask.alpha instanceof Uint8Array) ||
        !Number.isInteger(source.mask.pixelWidth) ||
        !Number.isInteger(source.mask.pixelHeight) ||
        source.mask.pixelWidth <= 0 ||
        source.mask.pixelHeight <= 0 ||
        source.mask.alpha.length !== source.mask.pixelWidth * source.mask.pixelHeight ||
        !finite(source.mask.origin?.x, source.mask.origin?.y) ||
        (source.mask.frontRadius !== Infinity &&
          (!finite(source.mask.frontRadius) || source.mask.frontRadius < 0)))) ||
    (source.bounds &&
      (!finite(source.bounds.x, source.bounds.y, source.bounds.width, source.bounds.height) ||
        source.bounds.width < 0 ||
        source.bounds.height < 0))
  )
    throw new Error('Invalid fire source: expected finite coordinates and nonnegative geometry');
  return {
    ...source,
    point: { ...source.point },
    ...(source.bounds && { bounds: { ...source.bounds } }),
    ...(source.profile && { profile: { ...source.profile } }),
    ...(source.mask && {
      mask: {
        ...source.mask,
        alpha: source.mask.alpha.slice(),
        origin: { ...source.mask.origin },
      },
    }),
  };
}

export function fireGap(source: FireSource, rect: Rect): number {
  if (source.mask && source.bounds)
    return maskedFireGap(
      {
        rect: source.bounds,
        alpha: source.mask.alpha,
        pixelWidth: source.mask.pixelWidth,
        pixelHeight: source.mask.pixelHeight,
      },
      source.mask.origin,
      source.mask.frontRadius,
      rect,
      source.radiusPx,
    );
  if (source.bounds) {
    const a = source.bounds;
    return Math.hypot(
      Math.max(rect.x - a.x - a.width, a.x - rect.x - rect.width, 0),
      Math.max(rect.y - a.y - a.height, a.y - rect.y - rect.height, 0),
    );
  }
  return Math.hypot(
    Math.max(rect.x - source.point.x, 0, source.point.x - rect.x - rect.width),
    Math.max(rect.y - source.point.y, 0, source.point.y - rect.y - rect.height),
  );
}

export function fireExposure(dt: number, source: FireSource, rect: Rect, spreadSeconds: number) {
  const gap = fireGap(source, rect);
  if (gap > source.radiusPx) return 0;
  return (
    (dt / Math.max(0.01, source.spreadSeconds ?? spreadSeconds)) *
    (1.5 - (0.5 * gap) / Math.max(source.radiusPx, 1))
  );
}

/** Bound work for large authored surfaces while retaining the original spacing on small ones. */
export function boundedFireGrid(bounds: Rect, spacing: number, maxSamples = 1024): Vec2[] {
  const { x, y, width, height } = bounds;
  const originalColumns = Math.max(1, Math.ceil(width / Math.max(1, spacing)));
  const originalRows = Math.max(1, Math.ceil(height / Math.max(1, spacing)));
  const scale = Math.min(1, Math.sqrt(maxSamples / (originalColumns * originalRows)));
  let columns = Math.min(maxSamples, Math.max(1, Math.floor(originalColumns * scale)));
  const rows = Math.min(maxSamples, Math.max(1, Math.floor(originalRows * scale)));
  columns = Math.min(columns, Math.max(1, Math.floor(maxSamples / rows)));
  const points: Vec2[] = [];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++)
      points.push({
        x: x + ((column + 0.5) * width) / columns,
        y: y + ((row + 0.5) * height) / rows,
      });
  return points;
}

/** Sample an active footprint densely enough that a nearby liquid patch sees its edge. */
export function fireSourcePoints(source: FireSource, region?: Rect): Vec2[] {
  if (!source.bounds) return [source.point];
  const bounds = source.bounds;
  const padding = source.radiusPx;
  const query = region
    ? {
        x: Math.max(bounds.x, region.x - padding),
        y: Math.max(bounds.y, region.y - padding),
        width:
          Math.min(bounds.x + bounds.width, region.x + region.width + padding) -
          Math.max(bounds.x, region.x - padding),
        height:
          Math.min(bounds.y + bounds.height, region.y + region.height + padding) -
          Math.max(bounds.y, region.y - padding),
      }
    : bounds;
  if (query.width <= 0 || query.height <= 0) return [];
  return boundedFireGrid(query, Math.max(1, source.radiusPx)).filter(
    (point) =>
      !source.mask || fireGap({ ...source, radiusPx: 0 }, { ...point, width: 0, height: 0 }) === 0,
  );
}

type BurningMask = {
  rect: Rect;
  alpha: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
};

/** Query the active raster cells near one receiver instead of publishing a page-sized grid. */
export function maskedFireGap(
  mask: BurningMask,
  origin: Vec2,
  frontRadius: number,
  target: Rect,
  maxGap: number,
): number {
  const { rect, alpha, pixelWidth, pixelHeight } = mask;
  if (rect.width <= 0 || rect.height <= 0) return Infinity;
  const left = Math.max(0, Math.floor(((target.x - maxGap - rect.x) / rect.width) * pixelWidth));
  const right = Math.min(
    pixelWidth - 1,
    Math.floor(((target.x + target.width + maxGap - rect.x) / rect.width) * pixelWidth),
  );
  const top = Math.max(0, Math.floor(((target.y - maxGap - rect.y) / rect.height) * pixelHeight));
  const bottom = Math.min(
    pixelHeight - 1,
    Math.floor(((target.y + target.height + maxGap - rect.y) / rect.height) * pixelHeight),
  );
  let nearest = Infinity;
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      if (alpha[y * pixelWidth + x] <= 32) continue;
      const cell: Rect = {
        x: rect.x + (x * rect.width) / pixelWidth,
        y: rect.y + (y * rect.height) / pixelHeight,
        width: rect.width / pixelWidth,
        height: rect.height / pixelHeight,
      };
      if (
        Math.hypot(cell.x + cell.width / 2 - origin.x, cell.y + cell.height / 2 - origin.y) >
        frontRadius
      )
        continue;
      nearest = Math.min(
        nearest,
        Math.hypot(
          Math.max(target.x - cell.x - cell.width, cell.x - target.x - target.width, 0),
          Math.max(target.y - cell.y - cell.height, cell.y - target.y - target.height, 0),
        ),
      );
    }
  return nearest;
}

type CachedFootprint = {
  alpha: Uint8Array;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
  radius: number;
  points: { x: number; y: number }[];
};

const footprints = new WeakMap<BurningMask, CachedFootprint>();

/** Turn a fuel object's painted pixels into stable heat contacts, including thin text. */
export function burningFuelSources(mask: BurningMask, profile: FireBehavior): FireSource[] {
  const { rect, alpha, pixelWidth, pixelHeight } = mask;
  const radius = profile.spreadRadiusPx;
  let footprint = footprints.get(mask);
  if (
    !footprint ||
    footprint.alpha !== alpha ||
    footprint.width !== rect.width ||
    footprint.height !== rect.height ||
    footprint.pixelWidth !== pixelWidth ||
    footprint.pixelHeight !== pixelHeight ||
    footprint.radius !== radius
  ) {
    const spacing = Math.max(1, radius * 0.75);
    const columns = Math.max(1, Math.ceil(rect.width / spacing));
    const rows = Math.max(1, Math.ceil(rect.height / spacing));
    const cells: ({ x: number; y: number; distance: number } | undefined)[] = Array(columns * rows);
    const include = (x: number, y: number) => {
      const column = Math.min(columns - 1, Math.floor(x / spacing));
      const row = Math.min(rows - 1, Math.floor(y / spacing));
      const index = row * columns + column;
      const centerX = ((column + 0.5) * rect.width) / columns;
      const centerY = ((row + 0.5) * rect.height) / rows;
      const distance = (x - centerX) ** 2 + (y - centerY) ** 2;
      if (!cells[index] || distance < cells[index].distance) cells[index] = { x, y, distance };
    };
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const x = ((column + 0.5) * rect.width) / columns;
        const y = ((row + 0.5) * rect.height) / rows;
        const px = Math.min(pixelWidth - 1, Math.floor((x / rect.width) * pixelWidth));
        const py = Math.min(pixelHeight - 1, Math.floor((y / rect.height) * pixelHeight));
        if (alpha[py * pixelWidth + px] > 32) include(x, y);
      }
    for (let py = 0; py < pixelHeight; py++)
      for (let px = 0; px < pixelWidth; px++) {
        if (alpha[py * pixelWidth + px] <= 32) continue;
        include(((px + 0.5) * rect.width) / pixelWidth, ((py + 0.5) * rect.height) / pixelHeight);
      }
    footprint = {
      alpha,
      width: rect.width,
      height: rect.height,
      pixelWidth,
      pixelHeight,
      radius,
      points: cells.filter((point) => point !== undefined).map(({ x, y }) => ({ x, y })),
    };
    footprints.set(mask, footprint);
  }
  return footprint.points.map((point) => ({
    point: { x: rect.x + point.x, y: rect.y + point.y },
    radiusPx: radius,
    spreadSeconds: profile.spreadSeconds,
    profile,
  }));
}
