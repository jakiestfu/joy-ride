import type { ObjectSpec } from './contracts';
import { record, fail, type RecordValue } from './validation-values';
import { validateObjectSpec } from './validation';

export function mergeValue(
  previous: unknown,
  next: unknown,
  path: readonly string[] = [],
): unknown {
  if (next === undefined) return previous;
  if (next === true && previous && typeof previous === 'object' && !Array.isArray(previous))
    return previous;
  if (next && typeof next === 'object' && !Array.isArray(next)) {
    const options = record(next, 'object');
    if (
      path.length === 2 &&
      path[0] === 'slots' &&
      options.action !== undefined &&
      previous &&
      typeof previous === 'object' &&
      (previous as RecordValue).action !== options.action
    )
      previous = undefined;
    const result = {
      ...(previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}),
    } as RecordValue;
    for (const [key, value] of Object.entries(next)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key))
        fail(key, 'reserved option name');
      if (value !== undefined) result[key] = mergeValue(result[key], value, [...path, key]);
    }
    return result;
  }
  return next;
}
/** Resolve recipe references after this merge, then validate the complete spec. */
export function mergeConfigurationLayers(...layers: readonly unknown[]): Record<string, unknown> {
  let result: unknown = {};
  for (const layer of layers) {
    if (layer === undefined || layer === null) continue;
    const next = { ...record(layer, 'object') };
    for (const field of ['trigger'])
      if (typeof next[field] === 'string') next[field] = { preset: next[field] };
    result = mergeValue(result, next);
  }
  return structuredClone(result) as Record<string, unknown>;
}
/** Properties merge deeply; arrays replace and undefined never erases a lower layer. */
export function mergeObjectSpecs(...layers: readonly unknown[]): ObjectSpec {
  return validateObjectSpec(mergeConfigurationLayers(...layers));
}
