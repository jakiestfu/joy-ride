import type { AlphaMask } from '../../physics/vehicle/vehicle-mask';
import type { FluidWall, FluidQuality } from './fluid-config';
import { v, type Vec2 } from '../../vehicle/simulation';

/** Theme colors and emission tuning for the shared ghost fluid field. */
export const ghostFluidConfig = {
  lightColor: [0.012, 0.015, 0.021] as const,
  darkColor: [0.98, 0.985, 1] as const,
  vorticity: 23,
  /** Cap only the motion imparted to smoke; the vehicle and emission points still move normally. */
  maxMotionSpeedPxPerSecond: 260,
  emissionFactor: 1.2,
  wakeSpeedPxPerSecond: 260,
  wakeEmissionFactor: 1.6,
  wakeFlowFactor: 0.18,
  wallSmokeFactor: 1.45,
  emergenceSmokeFactor: 1.7,
  emergenceFadeSeconds: 0.8,
  emissionPerSecond: 0.82,
  driftPixelsPerSecond: 27,
  radiusFactor: 0.17,
  bodyInfluence: 0.24,
};

/** Fraction of a rotated vehicle footprint inside visible solid walls. */
export function ghostWallCoverage(
  center: Vec2,
  forward: Vec2,
  halfLength: number,
  halfWidth: number,
  walls: readonly FluidWall[],
): number {
  if (!walls.length) return 0;
  const side = v(-forward.y, forward.x);
  const reachX = Math.abs(forward.x) * halfLength + Math.abs(side.x) * halfWidth;
  const reachY = Math.abs(forward.y) * halfLength + Math.abs(side.y) * halfWidth;
  const nearbyWalls = walls.filter(
    (wall) =>
      wall.x <= center.x + reachX &&
      wall.x + wall.width >= center.x - reachX &&
      wall.y <= center.y + reachY &&
      wall.y + wall.height >= center.y - reachY,
  );
  if (!nearbyWalls.length) return 0;
  let covered = 0;
  const columns = 7;
  const rows = 5;
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const along = (((column + 0.5) / columns) * 2 - 1) * halfLength;
      const across = (((row + 0.5) / rows) * 2 - 1) * halfWidth;
      const x = center.x + forward.x * along + side.x * across;
      const y = center.y + forward.y * along + side.y * across;
      if (
        nearbyWalls.some(
          (wall) =>
            x >= wall.x && x <= wall.x + wall.width && y >= wall.y && y <= wall.y + wall.height,
        )
      )
        covered++;
    }
  return covered / (columns * rows);
}

const shapePoints = new WeakMap<AlphaMask, Map<FluidQuality, readonly Vec2[]>>();

/** Sample the existing sprite alpha mask once, so the field is born in the vehicle's shape. */
export function ghostShapePoints(mask: AlphaMask, quality: FluidQuality = 'high'): readonly Vec2[] {
  let levels = shapePoints.get(mask);
  const cached = levels?.get(quality);
  if (cached) return cached;
  const points: Vec2[] = [];
  // High-resolution dye cannot recover an outline fed by only a handful of stamps.
  const detail = quality === 'high' ? 4 : quality === 'medium' ? 2 : 1;
  const rows = 4 * detail;
  const columns = 9 * detail;
  const solidAt = (row: number, column: number) => {
    if (row < 0 || row >= rows || column < 0 || column >= columns) return false;
    const sourceX = Math.min(
      mask.columns - 1,
      Math.floor(((column + 0.5) / columns) * mask.columns),
    );
    const sourceY = Math.min(mask.rows - 1, Math.floor(((row + 0.5) / rows) * mask.rows));
    return !!mask.solid[sourceY * mask.columns + sourceX];
  };
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      if (!solidAt(row, column)) continue;
      // An edge-fed field retains the image's silhouette without filling its
      // cabin with uniform dye. The moving wisps emerge from its actual outline.
      if (
        !solidAt(row - 1, column) ||
        !solidAt(row + 1, column) ||
        !solidAt(row, column - 1) ||
        !solidAt(row, column + 1)
      )
        points.push(v(((column + 0.5) / columns) * 2 - 1, ((row + 0.5) / rows) * 2 - 1));
    }
  if (!points.length) points.push(v());
  if (!levels) shapePoints.set(mask, (levels = new Map()));
  levels.set(quality, points);
  return points;
}
