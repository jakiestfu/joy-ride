import type { DeepReadonly } from '../authoring/config/schema';

/** Freeze owned data, while leaving host DOM references under host ownership. */
export function readOnly<T>(value: T): DeepReadonly<T> {
  if (
    value &&
    typeof value === 'object' &&
    !(typeof Node !== 'undefined' && value instanceof Node)
  ) {
    for (const child of Object.values(value)) readOnly(child);
    Object.freeze(value);
  }
  return value as DeepReadonly<T>;
}
