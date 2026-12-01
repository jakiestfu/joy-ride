import { validateDebrisOptions } from '../../effects/debris';
import { validateVehicleSlotPatch } from '../../vehicle/slots';
import {
  fail,
  record,
  has,
  fields,
  string,
  boolean,
  number,
  oneOf,
  color,
  positive,
  unit,
  nonnegative,
  appearance,
  capability,
} from './validation-values';

export const breakableRules = { health: positive };
export const burnableRules = {
  burnSeconds: positive,
  ignitionSeconds: nonnegative,
  spreadSeconds: nonnegative,
};
export const combustibleRules = {
  health: positive,
  burnSeconds: positive,
  blastRadiusPx: positive,
};
export const crushableRules = {
  scale: unit,
  opacity: unit,
  crushedClass: string,
  crushedPaintColor: (value: unknown, path: string) => color(value, path),
};
export const liquidElementRules = {
  kind: string,
  color: (value: unknown, path: string) => color(value, path, true),
  distanceM: nonnegative,
  opacity: unit,
  deformation: (value: unknown, path: string) => number(value, path, 0, 4),
};
export const triggerPresets = ['click', 'check', 'toggle', 'pickup', 'parking'] as const;
const classNames = (value: unknown, path: string) => {
  if (typeof value !== 'string') fail(path, 'expected a space-separated class string');
};
export const triggerRules = {
  preset: (value: unknown, path: string) => oneOf(value, triggerPresets, path),
  when: (value: unknown, path: string) => oneOf(value, ['enter', 'stop'], path),
  dwellSeconds: nonnegative,
  maxSpeedMps: nonnegative,
  action: (value: unknown, path: string) =>
    oneOf(value, ['event', 'click', 'check', 'uncheck', 'toggle'], path),
  event: string,
  repeat: (value: unknown, path: string) => oneOf(value, ['visit', 'vehicle', 'scene'], path),
  vehicles: (value: unknown, path: string) => oneOf(value, ['player', 'all'], path),
  target: string,
  consume: boolean,
  exitMarginPx: nonnegative,
  containment: (value: unknown, path: string) => oneOf(value, ['overlap', 'center', 'full'], path),
  requireExit: boolean,
  suspended: boolean,
  reveal: (value: unknown, path: string) => oneOf(value, ['departed'], path),
  enteredClass: classNames,
  dwellingClass: classNames,
  successClass: classNames,
};
function validateTrigger(value: unknown, path: string) {
  if (typeof value === 'boolean') return;
  if (typeof value === 'string') oneOf(value, triggerPresets, path);
  else fields(record(value, path), triggerRules, path);
}
export function validateSlots(value: unknown, path: string, complete = true) {
  validateVehicleSlotPatch(value, path, complete, fail);
}

export function validateJson(value: unknown, path: string, seen = new Set<object>()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    number(value, path, -Infinity);
    return;
  }
  if (typeof value !== 'object') return fail(path, 'metadata must be JSON-compatible');
  if (seen.has(value)) fail(path, 'metadata cannot contain cycles');
  seen.add(value);
  if (Array.isArray(value)) value.forEach((item, i) => validateJson(item, `${path}.${i}`, seen));
  else
    for (const [key, item] of Object.entries(record(value, path)))
      validateJson(item, `${path}.${key}`, seen);
  seen.delete(value);
}
export function validateHud(value: unknown, path: string, complete = true) {
  if (value === false) return;
  const options = record(value, path);
  fields(
    options,
    {
      field: (v, p) => oneOf(v, ['fps', 'speed', 'rpm', 'gear', 'health', 'points'], p),
      unit: (v, p) => oneOf(v, ['mph', 'kmh', 'mps'], p),
      precision: (v, p) => {
        number(v, p, 0, 4);
        if (!Number.isInteger(v)) fail(p, 'precision must be an integer');
      },
    },
    path,
  );
  if (complete && !has(options, 'field')) fail(`${path}.field`, 'choose one HUD metric');
  if (has(options, 'unit') && has(options, 'field') && options.field !== 'speed')
    fail(`${path}.unit`, 'only speed has a unit');
}
const sharedRules = {
  id: string,
  enabled: boolean,
  debris: (value: unknown) => {
    if (typeof value === 'boolean') return;
    validateDebrisOptions(value as import('../../effects/debris').DebrisOptions);
  },
  trigger: validateTrigger,
  hud: validateHud,
  meta: (value: unknown, path: string) => {
    record(value, path);
    validateJson(value, path);
  },
};
export const ordinaryRules = {
  ...sharedRules,
  object: string,
  solid: boolean,
  pushable: boolean,
  points: nonnegative,
  pickupEffectColor: (value: unknown, path: string) => color(value, path),
  liquid: (value: unknown, path: string) => {
    if (value === false) return;
    const options = record(value, path);
    fields(options, liquidElementRules, path);
    if (!has(options, 'kind')) fail(`${path}.kind`, 'choose a liquid');
  },
  breakable: (v: unknown, p: string) => capability(v, p, breakableRules),
  burnable: (v: unknown, p: string) => capability(v, p, burnableRules),
  combustible: (v: unknown, p: string) => capability(v, p, combustibleRules),
  crushable: (v: unknown, p: string) => capability(v, p, crushableRules),
};
export const vehicleRules = {
  id: string,
  vehicle: string,
  appearance,
  slots: validateSlots,
};
