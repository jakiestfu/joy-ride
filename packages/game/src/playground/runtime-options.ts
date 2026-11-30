import { normalizeVehicleLighting } from '../rendering/vehicle/vehicle-lighting-config';
import { readOnly } from '../state/read-only';
import type { DeepReadonly } from './schema';
import {
  coreOptionEntries,
  optionGroups,
  type DriveSettings,
  type CoreOptionsPatch,
  type RuntimeOptions,
  type RuntimeOptionsPatch,
} from '../options/catalog';
export type {
  DriveSettings,
  RuntimeOptions,
  RuntimeOptionsPatch,
  VehicleHintOptions,
} from '../options/catalog';

const defaults: Record<string, unknown> = { lighting: {} };
for (const entry of coreOptionEntries) {
  const target =
    entry.storage === 'lighting' ? (defaults.lighting as Record<string, unknown>) : defaults;
  target[entry.key] = structuredClone(entry.default);
}
export const defaultDriveSettings = readOnly(defaults as DriveSettings);
/** Safe-for-work is ordinary configuration, including a visitor game-settings lock. */
export const sfwRuntimeOptions: RuntimeOptionsPatch = {
  game: {
    vehicleDestructible: false,
    toolsEnabled: false,
    showHealthBars: false,
    deform: false,
    sparks: false,
  },
  dialog: {
    showVehicleNames: false,
    showLogo: false,
    showGithub: false,
    showGameSettings: false,
    vehicleTabs: ['vehicle', 'controls'],
    accentColor: '#000000',
  },
};
export function runtimeOptions(settings: DriveSettings): DeepReadonly<RuntimeOptions> {
  const output = Object.fromEntries(optionGroups.map((group) => [group, {}])) as Record<
    string,
    Record<string, unknown>
  >;
  const lighting = normalizeVehicleLighting(settings.lighting);
  for (const entry of coreOptionEntries) {
    output[entry.category][entry.key] =
      entry.storage === 'lighting'
        ? lighting[entry.key as keyof NonNullable<DriveSettings['lighting']>]
        : settings[entry.key as keyof DriveSettings];
  }
  return readOnly(structuredClone(output) as RuntimeOptions);
}
/** Apply a validated, atomic host update using the shared option catalog. */
export function updateRuntimeOptions(
  current: DriveSettings,
  patch: RuntimeOptionsPatch,
): DriveSettings {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch))
    throw new TypeError('Runtime options must be an object');
  const next = {
    ...structuredClone(current),
    lighting: normalizeVehicleLighting(current.lighting),
  };
  for (const [group, values] of Object.entries(patch)) {
    if (!(optionGroups as readonly string[]).includes(group))
      throw new TypeError(`Unknown runtime option: ${group}`);
    if (values === undefined) continue;
    if (!values || typeof values !== 'object' || Array.isArray(values))
      throw new TypeError(`options.${group} must be an object`);
    for (const [key, value] of Object.entries(values)) {
      const entry = coreOptionEntries.find(
        (entry) => entry.category === group && entry.key === key,
      );
      if (!entry) throw new TypeError(`Unknown option: ${group}.${key}`);
      if (value === undefined && entry.default !== undefined) continue;
      if (!entry.valid(value))
        throw new TypeError(
          `Invalid ${key === 'dialogTheme' ? 'dialog theme' : entry.label}: ${group}.${key}`,
        );
      if (entry.storage === 'lighting')
        (next.lighting as unknown as Record<string, unknown>)[key] = value;
      else (next as unknown as Record<string, unknown>)[key] = structuredClone(value);
    }
  }
  return next;
}
/** Components with flat props consume the same definitions and validation as the public API. */
export function resolveCoreOptions(
  patch: CoreOptionsPatch = {},
): DriveSettings & { lighting: NonNullable<DriveSettings['lighting']> } {
  const grouped: Record<string, Record<string, unknown>> = {};
  for (const entry of coreOptionEntries) {
    if (entry.storage === 'lighting') continue;
    const value = patch[entry.key as keyof DriveSettings];
    if (value !== undefined) (grouped[entry.category] ??= {})[entry.key] = value;
  }
  if (patch.lighting !== undefined) {
    if (!patch.lighting || typeof patch.lighting !== 'object' || Array.isArray(patch.lighting))
      throw new TypeError('lighting must be an object');
    for (const [key, value] of Object.entries(patch.lighting)) {
      const entry = coreOptionEntries.find(
        (entry) => entry.storage === 'lighting' && entry.key === key,
      );
      if (!entry) throw new TypeError(`Unknown lighting option: ${key}`);
      (grouped[entry.category] ??= {})[key] = value;
    }
  }
  const settings = updateRuntimeOptions(defaultDriveSettings, grouped as RuntimeOptionsPatch);
  return { ...settings, lighting: normalizeVehicleLighting(settings.lighting) };
}
/** Apply the catalog’s visitor visibility rules to dialog edits. */
export function visitorSettingsPatch(
  settings: DriveSettings,
  patch: Partial<DriveSettings>,
): Partial<DriveSettings> {
  const result: Record<string, unknown> = {};
  for (const entry of coreOptionEntries) {
    if (entry.visitor === false || (entry.category === 'game' && !settings.showGameSettings))
      continue;
    if (entry.storage === 'lighting') {
      const value = patch.lighting?.[entry.key as keyof NonNullable<DriveSettings['lighting']>];
      if (Object.hasOwn(patch.lighting ?? {}, entry.key) && entry.valid(value)) {
        result.lighting ??= normalizeVehicleLighting(settings.lighting);
        (result.lighting as Record<string, unknown>)[entry.key] = value;
      }
    } else {
      const value = patch[entry.key as keyof DriveSettings];
      if (value !== undefined && entry.valid(value)) result[entry.key] = structuredClone(value);
    }
  }
  return result as Partial<DriveSettings>;
}
