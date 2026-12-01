import { optionGroups, sfwRuntimeOptions } from '@joy-ride/engine/playground';
import type { MountOptions } from '../contracts';

const presets = { sfw: sfwRuntimeOptions } satisfies Record<string, MountOptions>;
export type MountPreset = keyof typeof presets;

/** Return ordinary mount options. Overrides win within each runtime group. */
export function getMountPreset(id: string, overrides: MountOptions = {}): MountOptions {
  const base = presets[id as keyof typeof presets];
  if (!base) throw new RangeError(`Unknown Joy Ride preset: ${id}`);
  const options = { ...base, ...overrides };
  for (const group of optionGroups) {
    if (base[group] || overrides[group]) {
      Object.assign(options, {
        [group]: { ...base[group], ...overrides[group] },
      });
    }
  }
  return options;
}
