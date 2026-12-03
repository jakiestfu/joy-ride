import type { LiquidColor, LiquidKind } from '../../physics/liquid/liquid-config';
import type { Vec2 } from '../../vehicle/simulation';

/** An authored page shape that becomes one live liquid field. */
export type LiquidElementSeed = {
  key: object;
  signature: string;
  kind: LiquidKind;
  color: LiquidColor;
  profile: LiquidElementProfile;
  bounds: { x: number; y: number; width: number; height: number };
  /** Native content promoted above the liquid; it can extend beyond the wet fill. */
  contentBounds?: { x: number; y: number; width: number; height: number };
  contains: (point: Vec2) => boolean;
  rasterize?: (
    resolution: number,
    center: Vec2,
    extentPx: number,
  ) => { mask: Uint8Array; coverage: number } | null;
};

export type LiquidElementProfile = {
  opacity: number;
  deformation: number;
  distanceM: number;
};

/** Four subpixel samples preserve rounded corners without tying the solver to DOM geometry. */
export function rasterizeLiquidFootprint(
  resolution: number,
  center: Vec2,
  extentPx: number,
  contains: (point: Vec2) => boolean,
  limits?: { left: number; top: number; right: number; bottom: number },
) {
  const mask = new Uint8Array(resolution * resolution);
  let coverage = 0;
  const firstX = limits
    ? Math.max(0, Math.floor(((limits.left - center.x) / extentPx + 0.5) * resolution) - 1)
    : 0;
  const lastX = limits
    ? Math.min(resolution, Math.ceil(((limits.right - center.x) / extentPx + 0.5) * resolution) + 1)
    : resolution;
  const firstY = limits
    ? Math.max(0, Math.floor(((limits.top - center.y) / extentPx + 0.5) * resolution) - 1)
    : 0;
  const lastY = limits
    ? Math.min(
        resolution,
        Math.ceil(((limits.bottom - center.y) / extentPx + 0.5) * resolution) + 1,
      )
    : resolution;
  for (let y = firstY; y < lastY; y++)
    for (let x = firstX; x < lastX; x++) {
      let hits = 0;
      for (let subY = 0; subY < 2; subY++)
        for (let subX = 0; subX < 2; subX++)
          if (
            contains({
              x: center.x + ((x + 0.25 + subX * 0.5) / resolution - 0.5) * extentPx,
              y: center.y + ((y + 0.25 + subY * 0.5) / resolution - 0.5) * extentPx,
            })
          )
            hits++;
      const value = Math.round((hits / 4) * 255);
      mask[y * resolution + x] = value;
      coverage += value / 255;
    }
  return { mask, coverage: coverage / (resolution * resolution) };
}
