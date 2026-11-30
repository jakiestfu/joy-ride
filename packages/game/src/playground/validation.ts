import type {
  ObjectPatch,
  ObjectSpec,
  VehiclePatch,
  VehicleConfiguration,
  PlayerConfiguration,
  RouteSpec,
} from './contracts';
import {
  record,
  fields,
  enabled,
  fail,
  string,
  keys,
  has,
  oneOf,
  nonnegative,
  type RecordValue,
} from './validation-values';
import {
  ordinaryRules,
  vehicleRules,
  validateSlots,
  validateHud,
  triggerRules,
} from './capability-rules';

/** Validate a page-object layer before recipe references and other layers are resolved. */
export function validateObjectPatch(input: unknown): ObjectPatch {
  const value = record(input, 'object');
  fields(value, { ...ordinaryRules, hud: (v, p) => validateHud(v, p, false) }, 'object');
  return structuredClone(value) as ObjectPatch;
}

/** Validate a complete page object atomically. Returned data is an owned copy. */
export function validateObjectSpec(input: unknown): ObjectSpec {
  const value = record(input, 'object');
  fields(value, ordinaryRules, 'object');
  if (enabled(value.combustible) && enabled(value.breakable))
    fail('object.combustible', 'combustible excludes breakable');
  if (enabled(value.crushable) && enabled(value.breakable))
    fail('object.crushable', 'crushable excludes breakable');
  if (enabled(value.crushable) && value.solid === true)
    fail('object.solid', 'crushable objects cannot be solid');
  if (
    enabled(value.hud) &&
    (enabled(value.breakable) ||
      enabled(value.burnable) ||
      value.pushable === true ||
      enabled(value.liquid))
  )
    fail('object.hud', 'HUD output cannot also own artwork or a liquid field');
  return structuredClone(value) as ObjectSpec;
}

export function validateVehiclePatch(input: unknown): VehiclePatch {
  const value = record(input, 'vehicle');
  fields(value, { ...vehicleRules, slots: (v, p) => validateSlots(v, p, false) }, 'vehicle');
  // Supplying a discriminator replaces the action, so it must supply every required field.
  const slots = value.slots as Record<string, RecordValue | false> | undefined;
  if (slots)
    for (const [key, slot] of Object.entries(slots))
      if (slot && slot.action !== undefined) validateSlots({ [key]: slot }, 'vehicle.slots');
  return structuredClone(value) as VehiclePatch;
}
export function validateVehicleConfiguration(input: unknown): VehicleConfiguration {
  const value = record(input, 'vehicle');
  fields(value, vehicleRules, 'vehicle');
  string(value.vehicle, 'vehicle.vehicle');
  return structuredClone(value) as VehicleConfiguration;
}
export function validatePlayerConfiguration(input: unknown): PlayerConfiguration {
  const value = record(input, 'player');
  keys(value, ['vehicle', 'appearance', 'slots'], 'player');
  return validateVehicleConfiguration(value);
}

export function validateRoute(input: unknown, path: string) {
  const value = record(input, path);
  fields(
    value,
    {
      order: (v, p) => oneOf(v, ['ordered', 'any'], p),
      progress: (v, p) => oneOf(v, ['vehicle', 'scene'], p),
      event: string,
      stops: (raw, p) => {
        if (!Array.isArray(raw) || !raw.length) fail(p, 'expected at least one stop');
        const ids = new Set<string>();
        for (const [index, stop] of (raw as unknown[]).entries()) {
          let id: string;
          if (typeof stop === 'string') id = string(stop, `${p}.${index}`);
          else {
            const options = record(stop, `${p}.${index}`);
            fields(
              options,
              {
                target: string,
                when: triggerRules.when,
                dwellSeconds: nonnegative,
                maxSpeedMps: nonnegative,
              },
              `${p}.${index}`,
            );
            id = string(options.target, `${p}.${index}.target`);
          }
          if (ids.has(id)) fail(p, `duplicate stop ${id}`);
          ids.add(id);
        }
      },
    },
    path,
  );
  if (!has(value, 'stops')) fail(`${path}.stops`, 'expected at least one stop');
}
export function validateRouteSpec(input: unknown): RouteSpec {
  validateRoute(input, 'route');
  return structuredClone(input) as RouteSpec;
}
