import { coreOptionEntries, type DriveSettings } from '../../options/catalog';

export type VehicleLightingOptions = NonNullable<DriveSettings['lighting']>;
export type VehicleLightToggle =
  | 'underglow'
  | {
      [K in keyof VehicleLightingOptions]-?: VehicleLightingOptions[K] extends boolean ? K : never;
    }[keyof VehicleLightingOptions];
const lightEntries = coreOptionEntries.filter((entry) => entry.storage === 'lighting');
export const defaultVehicleLighting: Readonly<VehicleLightingOptions> = Object.freeze(
  Object.fromEntries(
    lightEntries.map((entry) => [entry.key, entry.default]),
  ) as VehicleLightingOptions,
);
/** Low-level render callers get bounded fallbacks; public configuration validates strictly. */
export function normalizeVehicleLighting(
  options: Partial<VehicleLightingOptions> = {},
): VehicleLightingOptions {
  const result: Record<string, unknown> = {};
  for (const entry of lightEntries) {
    const value = options[entry.key as keyof VehicleLightingOptions];
    result[entry.key] =
      entry.control === 'number' && typeof value === 'number' && Number.isFinite(value)
        ? Math.max(entry.min!, Math.min(entry.max!, value))
        : entry.valid(value)
          ? value
          : entry.default;
  }
  return result as VehicleLightingOptions;
}
