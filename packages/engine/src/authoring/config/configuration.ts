import {
  definePlayground,
  validateObjectPatch,
  validateRouteSpec,
  validateObjectiveSpec,
  validatePlayerConfiguration,
  type DeepReadonly,
  type ObjectPatch,
  type PlaygroundDefinitions,
  type RouteSpec,
  type ObjectiveSpec,
  type VehicleConfiguration,
} from './schema';
import {
  defaultDriveSettings,
  runtimeOptions,
  updateRuntimeOptions,
  type RuntimeOptions,
  type RuntimeOptionsPatch,
} from '../../options/runtime-options';

export type NonSerializableDependency = { readonly path: string; readonly reason: string };
export class NonSerializableDependencyError extends Error {
  readonly code = 'JR_NON_SERIALIZABLE_DEPENDENCY';
  readonly dependencies: readonly NonSerializableDependency[];
  constructor(dependencies: readonly NonSerializableDependency[]) {
    super(
      `Configuration cannot be exported: ${dependencies.map(({ path, reason }) => `${path}: ${reason}`).join('; ')}`,
    );
    this.name = 'NonSerializableDependencyError';
    this.dependencies = Object.freeze(dependencies.map((entry) => Object.freeze({ ...entry })));
  }
}
export type SerializableBinding = {
  readonly target: string;
  readonly spec: DeepReadonly<ObjectPatch>;
};
export type PlaygroundConfigurationInput = RuntimeOptionsPatch & {
  audioSet?: string;
  persist?: { vehicle?: boolean; audio?: boolean };
  definitions?: DeepReadonly<PlaygroundDefinitions>;
  player?: DeepReadonly<Pick<VehicleConfiguration, 'vehicle' | 'appearance' | 'slots'>>;
  bindings?: readonly SerializableBinding[];
  routes?: Readonly<Record<string, RouteSpec>>;
  objectives?: Readonly<Record<string, ObjectiveSpec>>;
  entry?: {
    target: string | { xPx: number; yPx: number };
    delayMs?: number;
    stopAt?: { x?: number; y?: number; offsetXPx?: number; offsetYPx?: number };
    approach?: {
      angleRad?: number;
      distancePx?: number;
      initialSpeedMps?: number;
      fadeFraction?: number;
    };
    handbrake?: { steer?: number };
  };
};
type PortableEntry = NonNullable<PlaygroundConfigurationInput['entry']>;
function entryRecord(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError(`${path} must be an object`);
  return value as Record<string, unknown>;
}
function entryKeys(value: Record<string, unknown>, path: string, keys: readonly string[]) {
  for (const key of Object.keys(value))
    if (!keys.includes(key)) throw new TypeError(`Unknown ${path} field: ${key}`);
}
function entryNumber(
  value: Record<string, unknown>,
  key: string,
  path: string,
  valid: (number: number) => boolean = () => true,
) {
  if (value[key] === undefined) return;
  if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || !valid(value[key]))
    throw new TypeError(`${path}.${key} must be a valid number`);
}
/** Validate the portable entry shape before a configuration is saved or mounted. */
export function validatePortableEntry(input: PortableEntry): PortableEntry {
  const entry = entryRecord(input, 'entry');
  entryKeys(entry, 'entry', ['target', 'delayMs', 'stopAt', 'approach', 'handbrake']);
  const target = entry.target;
  if (typeof target === 'string') {
    if (!target.trim()) throw new TypeError('entry.target must be a nonempty CSS selector');
  } else {
    const point = entryRecord(target, 'entry.target');
    entryKeys(point, 'entry.target', ['xPx', 'yPx']);
    entryNumber(point, 'xPx', 'entry.target');
    entryNumber(point, 'yPx', 'entry.target');
    if (point.xPx === undefined || point.yPx === undefined)
      throw new TypeError('entry.target requires xPx and yPx');
  }
  entryNumber(entry, 'delayMs', 'entry', (n) => n >= 0);
  if (entry.stopAt !== undefined) {
    const stop = entryRecord(entry.stopAt, 'entry.stopAt');
    entryKeys(stop, 'entry.stopAt', ['x', 'y', 'offsetXPx', 'offsetYPx']);
    for (const key of ['x', 'y', 'offsetXPx', 'offsetYPx']) entryNumber(stop, key, 'entry.stopAt');
  }
  if (entry.approach !== undefined) {
    const approach = entryRecord(entry.approach, 'entry.approach');
    entryKeys(approach, 'entry.approach', [
      'angleRad',
      'distancePx',
      'initialSpeedMps',
      'fadeFraction',
    ]);
    entryNumber(approach, 'angleRad', 'entry.approach');
    entryNumber(approach, 'distancePx', 'entry.approach', (n) => n > 0);
    entryNumber(approach, 'initialSpeedMps', 'entry.approach', (n) => n > 0);
    entryNumber(approach, 'fadeFraction', 'entry.approach', (n) => n >= 0 && n <= 1);
  }
  if (entry.handbrake !== undefined) {
    const handbrake = entryRecord(entry.handbrake, 'entry.handbrake');
    entryKeys(handbrake, 'entry.handbrake', ['steer']);
    entryNumber(handbrake, 'steer', 'entry.handbrake', (n) => Math.abs(n) <= 1);
  }
  return input;
}
/** Portable authoring, never a checkpoint or a serialization of the host document. */
export type PlaygroundConfiguration = DeepReadonly<
  Omit<PlaygroundConfigurationInput, keyof RuntimeOptions> &
    RuntimeOptions & {
      format: 'joy-ride-playground';
      version: 3;
    }
>;

function assertSerializable(
  value: unknown,
  path: string,
  dependencies: NonSerializableDependency[],
  seen = new Set<object>(),
) {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    value === undefined
  )
    return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value !== 'object') {
    dependencies.push({ path, reason: 'only finite JSON values can be exported' });
    return;
  }
  if (seen.has(value)) {
    dependencies.push({ path, reason: 'cyclic references cannot be exported' });
    return;
  }
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== null && Object.getPrototypeOf(prototype) !== null) {
    dependencies.push({
      path,
      reason: 'DOM references and strategy instances are not serializable',
    });
    return;
  }
  seen.add(value);
  for (const [key, item] of Object.entries(value))
    assertSerializable(item, `${path}.${key}`, dependencies, seen);
  seen.delete(value);
}
function freeze<T>(value: T): DeepReadonly<T> {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value as DeepReadonly<T>;
}
/** Fail rather than silently drop a function, element, live override, or unsupported reference. */
export function createPlaygroundConfiguration(
  input: PlaygroundConfigurationInput,
): PlaygroundConfiguration {
  const dependencies: NonSerializableDependency[] = [];
  assertSerializable(input, 'configuration', dependencies);
  if (dependencies.length) throw new NonSerializableDependencyError(dependencies);
  for (const key of Object.keys(input))
    if (
      ![
        'audioSet',
        'persist',
        'definitions',
        'player',
        'bindings',
        'routes',
        'objectives',
        'game',
        'dialog',
        'entry',
      ].includes(key)
    )
      throw new TypeError(`Unknown playground configuration field: ${key}`);
  if (input.audioSet !== undefined && !/^[a-z0-9][a-z0-9_-]*$/.test(input.audioSet))
    throw new TypeError('Audio set must be a folder name');
  if (input.persist !== undefined) {
    if (!input.persist || typeof input.persist !== 'object' || Array.isArray(input.persist))
      throw new TypeError('persist must be an object');
    for (const [key, value] of Object.entries(input.persist)) {
      if (key !== 'vehicle' && key !== 'audio')
        throw new TypeError(`Unknown persist field: ${key}`);
      if (typeof value !== 'boolean') throw new TypeError(`persist.${key} must be boolean`);
    }
  }
  if (input.entry !== undefined) validatePortableEntry(input.entry);
  const definitions = definePlayground(input.definitions ?? {});
  const player = input.player === undefined ? undefined : validatePlayerConfiguration(input.player);
  const bindings = input.bindings?.map((binding, index) => {
    if (typeof binding.target !== 'string' || !binding.target.trim())
      throw new NonSerializableDependencyError([
        {
          path: `bindings.${index}.target`,
          reason: 'use a selector instead of an element reference',
        },
      ]);
    return { target: binding.target, spec: validateObjectPatch(binding.spec) };
  });
  const routes =
    input.routes &&
    Object.fromEntries(
      Object.entries(input.routes).map(([id, spec]) => [id, validateRouteSpec(spec)]),
    );
  const objectives =
    input.objectives &&
    Object.fromEntries(
      Object.entries(input.objectives).map(([id, spec]) => [id, validateObjectiveSpec(spec)]),
    );
  const settings = runtimeOptions(
    updateRuntimeOptions(defaultDriveSettings, {
      game: input.game,
      dialog: input.dialog,
    }),
  );
  return freeze(
    structuredClone({
      ...input,
      definitions,
      player,
      bindings,
      routes,
      objectives,
      ...settings,
      format: 'joy-ride-playground' as const,
      version: 3 as const,
    }),
  );
}
export function parsePlaygroundConfiguration(input: unknown): PlaygroundConfiguration {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new TypeError('Expected a playground configuration');
  const value = input as Record<string, unknown>;
  if (value.format !== 'joy-ride-playground' || value.version !== 3)
    throw new TypeError('Unsupported playground configuration format or version');
  for (const key of Object.keys(value))
    if (
      ![
        'format',
        'version',
        'audioSet',
        'persist',
        'definitions',
        'player',
        'bindings',
        'routes',
        'objectives',
        'game',
        'dialog',
        'entry',
      ].includes(key)
    )
      throw new TypeError(`Unknown playground configuration field: ${key}`);
  const { format: _format, version: _version, ...configuration } = value;
  return createPlaygroundConfiguration(configuration as PlaygroundConfigurationInput);
}
