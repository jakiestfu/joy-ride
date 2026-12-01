import {
  defaultDriveSettings,
  mergeConfigurationLayers,
  runtimeOptions,
  type PlaygroundConfiguration,
  type PlaygroundConfigurationInput,
  type VehicleDefinition,
} from '@joy-ride/engine/playground';
import { defaultVehicleSlots, vehiclePresets } from '@joy-ride/engine/vehicles';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, index) => same(item, b[index]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => same(a[key], b[key]));
}
const withoutIdentity = (recipe: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(recipe).filter(([key]) => key !== 'id' && key !== 'base'));

function differences(value: unknown, baseline: unknown): unknown {
  if (same(value, baseline)) return undefined;
  if (!isRecord(value) || !isRecord(baseline)) return value;
  const changed = Object.fromEntries(
    Object.entries(value)
      .map(([key, entry]) => [key, differences(entry, baseline[key])] as const)
      .filter(([, entry]) => entry !== undefined),
  );
  return Object.keys(changed).length ? changed : undefined;
}

function compactVehicle(recipe: VehicleDefinition): VehicleDefinition {
  const builtIns = Object.values(vehiclePresets);
  const source = builtIns.find((preset) => preset.id === recipe.base);
  if (!source) return recipe;
  const resolved = mergeConfigurationLayers(source, recipe);
  let compact: VehicleDefinition = recipe;
  for (const candidate of builtIns) {
    const overrides = Object.fromEntries(
      Object.entries(resolved).filter(
        ([key, value]) =>
          key !== 'id' && key !== 'base' && !same(value, candidate[key as keyof typeof candidate]),
      ),
    );
    const next = { base: candidate.id, ...overrides } as VehicleDefinition;
    if (
      !same(withoutIdentity(mergeConfigurationLayers(candidate, next)), withoutIdentity(resolved))
    )
      continue;
    if (JSON.stringify(next).length < JSON.stringify(compact).length) compact = next;
  }
  return compact;
}

function vehicleSlots(vehicle: string, definitions: PlaygroundConfiguration['definitions']) {
  const chain: VehicleDefinition[] = [];
  const visited = new Set<string>();
  let name = vehicle;
  while (definitions?.vehicles?.[name] && !visited.has(name)) {
    visited.add(name);
    const recipe = definitions.vehicles[name];
    chain.unshift(recipe);
    name = recipe.base;
  }
  return mergeConfigurationLayers(
    { slots: defaultVehicleSlots },
    ...chain.map((recipe) => ({ slots: recipe.slots })),
  ).slots as Record<string, unknown>;
}

/** Emit only authored differences; the public runtime restores all omitted defaults. */
export function compactEmbedConfiguration(
  configuration: PlaygroundConfiguration,
): PlaygroundConfigurationInput {
  const baseline = runtimeOptions(defaultDriveSettings);
  const options = differences(
    { game: configuration.game, dialog: configuration.dialog },
    baseline,
  ) as PlaygroundConfigurationInput | undefined;
  const definitions = configuration.definitions
    ? {
        ...Object.fromEntries(
          Object.entries(configuration.definitions).filter(
            ([, entries]) => Object.keys(entries ?? {}).length,
          ),
        ),
        ...(configuration.definitions.vehicles
          ? {
              vehicles: Object.fromEntries(
                Object.entries(configuration.definitions.vehicles).map(([name, recipe]) => [
                  name,
                  compactVehicle(recipe),
                ]),
              ),
            }
          : {}),
      }
    : undefined;
  const baseSlots = configuration.player
    ? vehicleSlots(configuration.player.vehicle, definitions)
    : undefined;
  const player = configuration.player
    ? {
        vehicle: configuration.player.vehicle,
        ...(configuration.player.appearance && configuration.player.appearance !== 'auto'
          ? { appearance: configuration.player.appearance }
          : {}),
        ...(configuration.player.slots
          ? {
              slots: Object.fromEntries(
                Object.entries(configuration.player.slots).filter(
                  ([slot, value]) => !same(value, baseSlots?.[slot]),
                ),
              ),
            }
          : {}),
      }
    : undefined;
  if (player?.slots && !Object.keys(player.slots).length) delete player.slots;
  return {
    ...(configuration.audioSet && configuration.audioSet !== 'default'
      ? { audioSet: configuration.audioSet }
      : {}),
    ...(configuration.persist &&
    (configuration.persist.vehicle === false || configuration.persist.audio === false)
      ? { persist: configuration.persist }
      : {}),
    ...(definitions && Object.values(definitions).some((items) => Object.keys(items ?? {}).length)
      ? { definitions }
      : {}),
    ...(player ? { player } : {}),
    ...(configuration.bindings?.length ? { bindings: configuration.bindings } : {}),
    ...(configuration.objectives && Object.keys(configuration.objectives).length
      ? { objectives: configuration.objectives }
      : {}),
    ...(configuration.routes && Object.keys(configuration.routes).length
      ? { routes: configuration.routes }
      : {}),
    ...(configuration.entry ? { entry: configuration.entry } : {}),
    ...options,
  } as PlaygroundConfigurationInput;
}
