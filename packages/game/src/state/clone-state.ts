/** Copy engine-owned data without sharing mutable arrays or objects with a checkpoint. */
export function cloneState<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (typeof value === 'function') throw new Error('Functions are not checkpoint state');
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value) as T;
  if (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) {
    const copy = document.createElement('canvas');
    copy.width = value.width;
    copy.height = value.height;
    copy.getContext('2d')?.drawImage(value, 0, 0);
    seen.set(value, copy);
    return copy as T;
  }
  if (typeof Node !== 'undefined' && value instanceof Node) return value;
  if (typeof Range !== 'undefined' && value instanceof Range) return value;
  if (typeof ImageData !== 'undefined' && value instanceof ImageData)
    return new ImageData(new Uint8ClampedArray(value.data), value.width, value.height) as T;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) copy.push(cloneState(item, seen));
    return copy as T;
  }
  if (ArrayBuffer.isView(value)) {
    if (value instanceof DataView)
      return new DataView(
        value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength),
      ) as T;
    return new (value.constructor as { new (value: ArrayBufferView): T })(value);
  }
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);
    for (const [key, entry] of value) copy.set(cloneState(key, seen), cloneState(entry, seen));
    return copy as T;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    for (const item of value) copy.add(cloneState(item, seen));
    return copy as T;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && !Object.keys(value).length)
    throw new Error(`Cannot checkpoint ${value.constructor?.name ?? 'unknown engine resource'}`);
  const copy: Record<string, unknown> = Object.create(prototype);
  seen.set(value, copy);
  for (const [key, entry] of Object.entries(value)) copy[key] = cloneState(entry, seen);
  return copy as T;
}
