export class PlaygroundConfigurationError extends Error {
  readonly code = 'JR_INVALID_CONFIGURATION';
  constructor(
    public readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
    this.name = 'PlaygroundConfigurationError';
  }
}
export type RecordValue = Record<string, unknown>;
export const fail = (path: string, message: string): never => {
  throw new PlaygroundConfigurationError(path, message);
};
export const record = (value: unknown, path: string): RecordValue => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail(path, 'expected an option object');
  const prototype = Object.getPrototypeOf(value);
  const constructor = prototype && Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  if (
    prototype !== null &&
    (Object.getPrototypeOf(prototype) !== null ||
      typeof constructor !== 'function' ||
      Function.prototype.toString.call(constructor) !== Function.prototype.toString.call(Object))
  )
    return fail(path, 'expected an option object');
  return value as RecordValue;
};
export const has = (value: RecordValue, key: string) =>
  Object.hasOwn(value, key) && value[key] !== undefined;
export const enabled = (value: unknown) => value !== undefined && value !== false;
export const keys = (value: RecordValue, allowed: readonly string[], path: string) => {
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) fail(`${path}.${key}`, 'unknown option');
};
export const string = (value: unknown, path: string): string => {
  if (typeof value !== 'string' || !value.trim()) fail(path, 'expected a non-empty string');
  return value as string;
};
export const boolean = (value: unknown, path: string) => {
  if (typeof value !== 'boolean') fail(path, 'expected true or false');
};
export const number = (
  value: unknown,
  path: string,
  min = 0,
  max = Infinity,
  exclusive = false,
) => {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    (exclusive ? value <= min : value < min) ||
    value > max
  )
    fail(
      path,
      `expected a finite number ${exclusive ? 'greater than' : 'at least'} ${min}${max < Infinity ? ` and at most ${max}` : ''}`,
    );
};
export const oneOf = (value: unknown, choices: readonly string[], path: string) => {
  if (typeof value !== 'string' || !choices.includes(value))
    fail(path, `expected ${choices.join(', ')}`);
};
export const color = (value: unknown, path: string, automatic = false) => {
  if (automatic && value === 'auto') return;
  if (typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) return;
  if (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 255)
  )
    return;
  fail(path, 'expected a six-digit hex color or RGB tuple');
};
export const fields = (
  value: RecordValue,
  rules: Record<string, (value: unknown, path: string) => void>,
  path: string,
) => {
  keys(value, Object.keys(rules), path);
  for (const [key, rule] of Object.entries(rules))
    if (has(value, key)) rule(value[key], `${path}.${key}`);
};
export const positive = (value: unknown, path: string) => number(value, path, 0, Infinity, true);
export const unit = (value: unknown, path: string) => number(value, path, 0, 1);
export const nonnegative = (value: unknown, path: string) => number(value, path);
export const appearance = (value: unknown, path: string) =>
  oneOf(value, ['auto', 'light', 'dark'], path);
export const capability = (
  value: unknown,
  path: string,
  rules: Record<string, (value: unknown, path: string) => void>,
) => {
  if (typeof value === 'boolean') return;
  fields(record(value, path), rules, path);
};
