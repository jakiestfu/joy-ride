import type { DeepReadonly, PlaygroundDefinitions } from './contracts';
import {
  record,
  keys,
  fail,
  fields,
  string,
  color,
  unit,
  number,
  positive,
  oneOf,
  has,
  nonnegative,
  appearance,
  boolean,
  type RecordValue,
} from './validation-values';
import { validateSlots, validateJson } from './capability-rules';
import { validateObjective } from './objective-validation';
import { validateObjectSpec, validateRoute } from './validation';
import { mergeValue } from './composition';

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Catalog construction has no browser storage or module-global registration side effects. */
export function definePlayground(
  input: DeepReadonly<PlaygroundDefinitions>,
): DeepReadonly<PlaygroundDefinitions> {
  const value = record(input, 'definitions');
  keys(value, ['liquids', 'vehicles', 'objects', 'routes', 'objectives'], 'definitions');
  for (const [family, raw] of Object.entries(value)) {
    if (raw === undefined) continue;
    const recipes = record(raw, `definitions.${family}`);
    for (const [name, rawRecipe] of Object.entries(recipes)) {
      const path = `definitions.${family}.${name}`;
      if (
        !/^[a-z][a-z0-9-]{0,63}$/.test(name) ||
        ['constructor', 'prototype', '__proto__'].includes(name)
      )
        fail(path, 'use a lowercase recipe name');
      const recipe = record(rawRecipe, path);
      if (family === 'objects') validateObjectSpec(recipe);
      else if (family === 'routes') validateRoute(recipe, path);
      else if (family === 'objectives') validateObjective(recipe, path);
      else if (family === 'liquids') {
        fields(
          recipe,
          {
            base: string,
            color,
            thickness: unit,
            opacity: unit,
            deformation: (v, p) => number(v, p, 0, 4),
            conductive: boolean,
            burnable: boolean,
            burnLifetime: positive,
            fireSpreadMps: positive,
            effect: (v, p) => {
              const effect = record(v, p);
              fields(
                effect,
                {
                  lifetime: (raw, at) => {
                    const lifetime = record(raw, at);
                    fields(
                      lifetime,
                      { unit: (v, p) => oneOf(v, ['seconds', 'distanceM'], p), amount: positive },
                      at,
                    );
                    if (!has(lifetime, 'unit') || !has(lifetime, 'amount'))
                      fail(at, 'unit and amount are required');
                  },
                  modifiers: (raw, at) => {
                    for (const [key, n] of Object.entries(record(raw, at)))
                      nonnegative(n, `${at}.${key}`);
                  },
                  additiveModifiers: (raw, at) => {
                    for (const [key, n] of Object.entries(record(raw, at)))
                      number(n, `${at}.${key}`, -Infinity);
                  },
                  intensity: (v, p) => oneOf(v, ['linear', 'pulse', 'constant'], p),
                },
                p,
              );
              if (!has(effect, 'lifetime') || !has(effect, 'modifiers'))
                fail(p, 'lifetime and modifiers are required');
            },
          },
          path,
        );
        string(recipe.base, `${path}.base`);
      } else {
        const vehicleFields = [
          'base',
          'name',
          'description',
          'category',
          'make',
          'model',
          'year',
          'massKg',
          'health',
          'frontWeightFraction',
          'geometry',
          'exhaust',
          'lights',
          'roofRocket',
          'machineGuns',
          'flamethrower',
          'rockets',
          'lightning',
          'sound',
          'visual',
          'engineForceN',
          'reversePowerRatio',
          'maxReverseSpeedMps',
          'rollingResistance',
          'coastDecelerationMps2',
          'handbrakeDecelerationMps2',
          'serviceBrakeDecelerationMps2',
          'lateralResistance',
          'corneringAccelerationMps2',
          'maxSteerAngleRad',
          'handbrakeStrength',
          'drift',
          'launch',
          'driveBoost',
          'image',
          'appearance',
          'slots',
        ];
        keys(recipe, vehicleFields, path);
        string(recipe.base, `${path}.base`);
        if (has(recipe, 'appearance')) appearance(recipe.appearance, `${path}.appearance`);
        if (has(recipe, 'slots')) validateSlots(recipe.slots, `${path}.slots`);
        for (const [key, item] of Object.entries(recipe))
          if (typeof item === 'number') number(item, `${path}.${key}`, -Infinity);
        validateJson(mergeValue({}, recipe), path);
      }
    }
    for (const name of Object.keys(recipes)) {
      const seen = new Set<string>();
      let current: string | undefined = name;
      while (current && Object.hasOwn(recipes, current)) {
        if (seen.has(current))
          fail(`definitions.${family}.${name}.base`, 'recipe inheritance contains a cycle');
        seen.add(current);
        current = (recipes[current] as RecordValue).base as string | undefined;
      }
    }
  }
  return freeze(structuredClone(input));
}
