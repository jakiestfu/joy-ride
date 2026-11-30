import type { Vec2 } from '../../vehicle/simulation';
import { liquidConfig } from '../../physics/liquid/liquid-config';
import type { GroundField } from './ground-liquids';

/** Publish every burning boundary cell and a sparse interior. Edges must never disappear into buckets. */
export function burningLiquidSources(
  fields: readonly GroundField[],
  fireTime: number,
  heatReach: number,
): Vec2[] {
  const sources: Vec2[] = [];
  for (const field of fields) {
    const fire = field.fire;
    if (!fire || !liquidConfig[field.kind].burnable) continue;
    const size = fire.size;
    const stride = Math.max(1, Math.ceil(heatReach / fire.spacing));
    const active = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return false;
      const i = y * size + x;
      return fire.fuel[i] >= 0.035 && fire.starts[i] <= fireTime && fire.ends[i] > fireTime;
    };
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (!active(x, y)) continue;
        const edge =
          !active(x - 1, y) || !active(x + 1, y) || !active(x, y - 1) || !active(x, y + 1);
        if (edge || (x % stride === 0 && y % stride === 0)) sources.push(fire.point(y * size + x));
      }
  }
  return sources;
}
