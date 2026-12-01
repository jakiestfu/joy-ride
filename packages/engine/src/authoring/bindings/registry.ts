import { recordDriveCount } from '../../rendering/performance';
import {
  definePlayground,
  mergeConfigurationLayers,
  parsePlaygroundAttributes,
  playgroundSelector,
  validateObjectSpec,
  validateObjectPatch,
  PlaygroundConfigurationError,
  type PlaygroundDefinitions,
  type ObjectSpec,
  type ObjectPatch,
  type DeepReadonly,
  type VehicleDefinition,
  type LiquidDefinitionOptions,
} from '../config/schema';
import { NonSerializableDependencyError, type SerializableBinding } from '../config/configuration';
import {
  defineLiquid,
  liquidKind,
  disposeLiquid,
  type LiquidKind,
} from '../../physics/liquid/liquid-config';
import { vehiclePresets, type VehiclePreset } from '../../vehicle/presets';
import { parseVehiclePreset } from '../../vehicle/catalog';
import { defaultVehicleSlots } from '../../vehicle/slots';
import { cloneState } from '../../state/clone-state';

export type PlaygroundTarget = string | Element | Iterable<Element>;
export type PlaygroundObject = {
  readonly id: string;
  readonly target: Element;
  readonly spec: DeepReadonly<ObjectSpec>;
  readonly revision: number;
};
export type PlaygroundDiagnostic = { code: string; message: string; target?: Element };
export type PlaygroundBinding = {
  readonly objects: readonly PlaygroundObject[];
  update(patch: ObjectPatch): void;
  replace(spec: ObjectPatch): void;
  refresh(): void;
  dispose(): void;
};
type Registration = {
  id: number;
  target: PlaygroundTarget;
  spec: ObjectPatch;
  disposed: boolean;
  internal: boolean;
};
export type PlaygroundRegistryState = {
  patches: Map<Element, ObjectPatch>;
  registrations: Map<number, ObjectPatch>;
};
/** Browser capabilities have explicit geometry/presentation adapters; unsupported targets never silently no-op. */
export function validatePlaygroundTarget(target: Element, spec: DeepReadonly<ObjectSpec>): void {
  if (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) return;
  for (const key of ['trigger', 'crushable', 'combustible', 'pushable'] as const) {
    if (spec[key])
      throw new PlaygroundConfigurationError(`object.${key}`, `${key} requires an HTML element`);
  }
  if (
    spec.liquid &&
    !(typeof SVGGeometryElement !== 'undefined' && target instanceof SVGGeometryElement)
  )
    throw new PlaygroundConfigurationError('object.liquid', 'liquid requires HTML or an SVG shape');
  const svgRoot = typeof SVGSVGElement !== 'undefined' && target instanceof SVGSVGElement;
  if (!svgRoot && (spec.breakable || spec.burnable))
    throw new PlaygroundConfigurationError(
      'object',
      'breakable and burnable artwork require HTML text/artwork or an SVG root',
    );
}

let serial = 0;
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** All authoring paths converge here before physics, decoration, or interaction observes them. */
export class PlaygroundRegistry {
  readonly definitions: DeepReadonly<PlaygroundDefinitions>;
  private readonly scope = ++serial;
  private readonly registrations = new Set<Registration>();
  private readonly records = new Map<Element, PlaygroundObject>();
  private snapshot: readonly PlaygroundObject[] = Object.freeze([]);
  private readonly identities = new WeakMap<Element, string>();
  private readonly patches = new Map<Element, ObjectPatch>();
  private readonly listeners = new Set<() => void>();
  private readonly diagnosticListeners = new Set<(diagnostic: PlaygroundDiagnostic) => void>();
  private readonly liquids = new Map<string, LiquidKind>();
  private readonly vehicles = new Map<string, VehiclePreset>();
  private readonly importedVehicles = new Map<string, VehicleDefinition>();
  private readonly importedLiquids = new Map<string, LiquidDefinitionOptions>();
  private observer?: MutationObserver;
  private dirty = true;
  private disposed = false;
  private nextId = 0;
  private nextRegistration = 0;
  private version = 0;
  private readonly pageStateChanged = () => this.invalidate();

  constructor(
    readonly root: Document | Element = document,
    definitions: DeepReadonly<PlaygroundDefinitions> = {},
  ) {
    this.definitions = definePlayground(definitions);
    try {
      for (const name of Object.keys(this.definitions.liquids ?? {})) this.resolveLiquid(name);
      for (const name of Object.keys(this.definitions.vehicles ?? {})) this.resolveVehicle(name);
      for (const recipe of Object.values(this.definitions.objects ?? {})) this.resolve(recipe);
      this.register(playgroundSelector, {}, true);
      this.observe();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private observe() {
    this.observer?.disconnect();
    this.observer ??= new MutationObserver((records) => {
      if (
        records.some((record) => {
          if (record.type !== 'attributes') {
            const target =
              record.target instanceof Element ? record.target : record.target.parentElement;
            // HUD text is output, not a new declaration or artwork source.
            return !(target && this.records.get(target)?.spec.hud);
          }
          const target = record.target instanceof Element ? record.target : null;
          if (target?.closest('[data-jr-embed],[data-jr-overlay],[data-jr-text-run]')) return false;
          // Selectors may depend on reflected form state or arbitrary attributes (:disabled,
          // :has(), escaped/whitespace attribute selectors). Do not guess dependencies by text.
          if (
            [...this.registrations].some(
              (registration) => !registration.internal && typeof registration.target === 'string',
            )
          )
            return true;
          const name = record.attributeName ?? '';
          return (
            name !== 'style' &&
            !['data-jr-trigger-state', 'data-jr-trigger-departed', 'data-jr-crushed'].includes(name)
          );
        })
      )
        this.invalidate();
    });
    for (const name of ['input', 'change', 'focusin', 'focusout'])
      this.root.addEventListener(name, this.pageStateChanged);
    this.observer.observe(this.root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  }

  private invalidate() {
    if (this.disposed || this.dirty) return;
    this.dirty = true;
    recordDriveCount('registry invalidations');
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onDiagnostic(listener: (diagnostic: PlaygroundDiagnostic) => void) {
    this.diagnosticListeners.add(listener);
    return () => this.diagnosticListeners.delete(listener);
  }

  report(error: unknown, target?: Element) {
    const diagnostic = {
      code: 'configuration',
      message: error instanceof Error ? error.message : String(error),
      target,
    };
    for (const listener of this.diagnosticListeners) listener(diagnostic);
    this.root.dispatchEvent(
      new CustomEvent('joyride:diagnostic', { bubbles: true, detail: diagnostic }),
    );
  }

  private targets(target: PlaygroundTarget): Element[] {
    if (typeof target === 'string') {
      const matches = [...this.root.querySelectorAll(target)];
      if (this.root instanceof Element && this.root.matches(target)) matches.unshift(this.root);
      return matches;
    }
    if (target instanceof Element) return [target];
    if (!target || typeof target[Symbol.iterator] !== 'function')
      throw new TypeError('Expected a selector, element, or iterable of elements');
    const elements = [...target];
    if (elements.some((element) => !(element instanceof Element)))
      throw new TypeError('Every binding target must be an Element');
    return [...new Set(elements)];
  }

  private accepts(target: Element) {
    return (
      target.isConnected &&
      !(this.root instanceof Element && target !== this.root && !this.root.contains(target)) &&
      !target.closest('[data-jr-embed],[data-jr-overlay]')
    );
  }

  private compose(
    target: Element,
    registrations: readonly Registration[] = [...this.registrations],
    patch = this.patches.get(target),
  ) {
    const selectors = registrations.filter(
      (registration) =>
        !registration.internal &&
        typeof registration.target === 'string' &&
        target.matches(registration.target),
    );
    const exact = registrations.filter(
      (registration) =>
        typeof registration.target !== 'string' &&
        this.targets(registration.target).includes(target),
    );
    const spec = this.resolve(
      mergeConfigurationLayers(
        ...selectors.map((registration) => registration.spec),
        parsePlaygroundAttributes(target),
        ...exact.map((registration) => registration.spec),
        patch,
      ),
    );
    validatePlaygroundTarget(target, spec);
    return spec;
  }

  private validateChange(
    targets: readonly Element[],
    registrations: readonly Registration[],
    patchTarget?: Element,
    patch?: ObjectPatch,
  ) {
    this.refresh();
    const changed = new Set(targets);
    const ids = new Set(
      [...this.records.values()]
        .filter((object) => !changed.has(object.target))
        .map((object) => object.id),
    );
    for (const target of targets) {
      if (!this.accepts(target)) continue;
      const spec = this.compose(
        target,
        registrations,
        target === patchTarget ? patch : this.patches.get(target),
      );
      const id = spec.id ?? this.identities.get(target);
      if (id && ids.has(id)) throw new Error(`Duplicate playground object ID: ${id}`);
      if (id) ids.add(id);
    }
  }

  bindAll(
    bindings: readonly { target: PlaygroundTarget; spec: ObjectPatch }[],
  ): PlaygroundBinding[] {
    const registered: PlaygroundBinding[] = [];
    try {
      for (const binding of bindings) registered.push(this.bind(binding.target, binding.spec));
      return registered;
    } catch (error) {
      for (const binding of registered) binding.dispose();
      throw error;
    }
  }

  bind(target: PlaygroundTarget, spec: ObjectPatch): PlaygroundBinding {
    return this.register(target, spec, false);
  }

  private register(
    target: PlaygroundTarget,
    spec: ObjectPatch,
    internal: boolean,
  ): PlaygroundBinding {
    if (this.disposed) throw new Error('Playground is disposed');
    const elements = internal ? [] : this.targets(target);
    const registration: Registration = {
      id: ++this.nextRegistration,
      target: typeof target === 'string' || target instanceof Element ? target : elements,
      spec: validateObjectPatch(spec) as ObjectPatch,
      disposed: false,
      internal,
    };
    if (!internal) this.validateChange(elements, [...this.registrations, registration]);
    this.registrations.add(registration);
    this.dirty = false;
    this.invalidate();
    const getObjects = () => {
      if (registration.disposed || this.disposed) return [];
      this.refresh();
      return this.targets(registration.target).flatMap(
        (element) => this.records.get(element) ?? [],
      );
    };
    return {
      get objects() {
        return getObjects();
      },
      update: (patch) => {
        if (registration.disposed || this.disposed) throw new Error('Binding is disposed');
        const next = {
          ...registration,
          spec: validateObjectPatch(
            mergeConfigurationLayers(registration.spec, patch),
          ) as ObjectPatch,
        };
        this.validateChange(
          this.targets(registration.target),
          [...this.registrations].map((item) => (item === registration ? next : item)),
        );
        registration.spec = next.spec;
        this.dirty = false;
        this.invalidate();
      },
      replace: (spec) => {
        if (registration.disposed || this.disposed) throw new Error('Binding is disposed');
        const next = { ...registration, spec: validateObjectPatch(spec) };
        this.validateChange(
          this.targets(registration.target),
          [...this.registrations].map((item) => (item === registration ? next : item)),
        );
        registration.spec = next.spec;
        this.dirty = false;
        this.invalidate();
      },
      refresh: () => {
        if (registration.disposed || this.disposed) throw new Error('Binding is disposed');
        this.dirty = false;
        this.invalidate();
        this.refresh();
      },
      dispose: () => {
        if (registration.disposed) return;
        registration.disposed = true;
        this.registrations.delete(registration);
        this.dirty = false;
        this.invalidate();
      },
    };
  }

  update(target: Element, patch: ObjectPatch) {
    if (this.disposed) throw new Error('Playground is disposed');
    this.refresh();
    if (!this.records.has(target)) throw new Error('Element is not registered');
    const next = validateObjectPatch(
      mergeConfigurationLayers(this.patches.get(target), patch),
    ) as ObjectPatch;
    this.validateChange([target], [...this.registrations], target, next);
    this.patches.set(target, next);
    this.dirty = false;
    this.invalidate();
  }

  get(target: Element) {
    this.refresh();
    return this.records.get(target);
  }
  get objects(): readonly PlaygroundObject[] {
    this.refresh();
    return this.snapshot;
  }

  refresh() {
    if (!this.dirty || this.disposed) return;
    this.dirty = false;
    const candidates = new Set<Element>();
    for (const registration of this.registrations)
      for (const target of this.targets(registration.target)) candidates.add(target);
    const ids = new Set<string>();
    const owners = new Map(
      [...this.records]
        .filter(([target]) => candidates.has(target) && this.accepts(target))
        .map(([target, object]) => [object.id, target]),
    );
    let changed = false;
    for (const target of candidates) {
      if (!this.accepts(target)) continue;
      try {
        const spec = this.compose(target);
        let id = spec.id ?? this.identities.get(target);
        id ??= `jr-${this.scope}-${++this.nextId}`;
        const owner = owners.get(id);
        if ((owner && owner !== target) || ids.has(id))
          throw new Error(`Duplicate playground object ID: ${id}`);
        ids.add(id);
        this.identities.set(target, id);
        const previous = this.records.get(target);
        if (!previous || JSON.stringify(previous.spec) !== JSON.stringify(spec)) {
          this.records.set(
            target,
            Object.freeze({ id, target, spec: freeze(spec), revision: ++this.version }),
          );
          changed = true;
        }
      } catch (error) {
        this.report(error, target);
      }
    }
    for (const [target] of this.records)
      if (!candidates.has(target) || !this.accepts(target)) {
        this.records.delete(target);
        this.patches.delete(target);
        changed = true;
      }
    if (changed) {
      this.snapshot = Object.freeze([...this.records.values()]);
      for (const listener of this.listeners) listener();
    }
  }

  validateObject(input: unknown): ObjectSpec {
    return this.resolve(input);
  }

  exportBindings(): readonly SerializableBinding[] {
    if (this.disposed) throw new Error('Playground is disposed');
    const authored = [...this.registrations].filter((registration) => !registration.internal);
    const dependencies = authored.flatMap((registration) =>
      typeof registration.target === 'string'
        ? []
        : [
            {
              path: `bindings.${registration.id}.target`,
              reason: 'an exact element binding has no portable selector',
            },
          ],
    );
    if (this.patches.size)
      dependencies.push({
        path: 'objectOverrides',
        reason: 'runtime object overrides are tied to live element identities',
      });
    if (dependencies.length) throw new NonSerializableDependencyError(dependencies);
    return authored.map((registration) => ({
      target: registration.target as string,
      spec: structuredClone(registration.spec),
    }));
  }

  exportDefinitions(): DeepReadonly<PlaygroundDefinitions> {
    if (this.disposed) throw new Error('Playground is disposed');
    return definePlayground({
      ...this.definitions,
      liquids: { ...this.definitions.liquids, ...Object.fromEntries(this.importedLiquids) },
      vehicles: { ...this.definitions.vehicles, ...Object.fromEntries(this.importedVehicles) },
    });
  }

  /** Imported editor vehicles become owned recipes rather than a second preset selection path. */
  registerVehiclePreset(name: string, input: VehiclePreset): string {
    if (this.disposed) throw new Error('Playground is disposed');
    if (
      this.definitions.vehicles?.[name] ||
      this.importedVehicles.has(name) ||
      Object.values(vehiclePresets).some((preset) => preset.id === name)
    )
      throw new Error(`Vehicle recipe already exists: ${name}`);
    const { id: _id, ...preset } = parseVehiclePreset(input);
    const recipe: VehicleDefinition = { ...preset, base: vehiclePresets.porsche911997.id };
    definePlayground({ vehicles: { [name]: recipe } });
    this.importedVehicles.set(name, recipe);
    return name;
  }

  vehicleName(id: string): string {
    for (const [name, preset] of this.vehicles) if (preset.id === id) return name;
    if (Object.values(vehiclePresets).some((preset) => preset.id === id)) return id;
    throw new NonSerializableDependencyError([
      { path: 'player.vehicle', reason: `vehicle ${id} has no authored recipe in this catalog` },
    ]);
  }

  private resolve(raw: unknown, seen = new Set<string>()): ObjectSpec {
    let spec = mergeConfigurationLayers(raw);
    if (typeof spec.object === 'string') {
      const name = spec.object;
      if (seen.has(name)) throw new Error(`Circular object definition: ${name}`);
      const recipe = this.definitions.objects?.[name];
      if (!recipe) throw new Error(`Unknown object definition: ${name}`);
      seen.add(name);
      const { object: _reference, ...properties } = spec;
      spec = mergeConfigurationLayers(this.resolve(recipe, seen), properties);
    }
    const liquid = spec.liquid as Record<string, unknown> | undefined;
    if (liquid && typeof liquid === 'object' && typeof liquid.kind === 'string')
      liquid.kind = this.resolveLiquid(liquid.kind);
    return validateObjectSpec(spec);
  }

  resolveLiquid(name: string, seen = new Set<string>()): LiquidKind {
    const cached = this.liquids.get(name);
    if (cached) return cached;
    const recipe = this.importedLiquids.get(name) ?? this.definitions.liquids?.[name];
    if (!recipe) return liquidKind(name as LiquidKind);
    if (seen.has(name)) throw new Error(`Circular liquid definition: ${name}`);
    seen.add(name);
    const base = this.resolveLiquid(recipe.base, seen);
    const prefix = `jr-${this.scope}-${this.liquids.size}-`;
    const liquid = defineLiquid(`${prefix}${name.slice(0, 64 - prefix.length)}`, {
      ...recipe,
      base,
    });
    this.liquids.set(name, liquid.kind);
    return liquid.kind;
  }

  /** Recover authored material references when exporting scene configuration. */
  liquidName(kind: string): string {
    for (const [name, registered] of this.liquids) if (registered === kind) return name;
    return kind;
  }

  resolveVehicle(name: string, seen = new Set<string>()): VehiclePreset {
    const cached = this.vehicles.get(name);
    if (cached) return cached;
    const recipe = this.importedVehicles.get(name) ?? this.definitions.vehicles?.[name];
    if (!recipe) {
      const builtin = Object.values(vehiclePresets).find((vehicle) => vehicle.id === name);
      if (!builtin) throw new Error(`Unknown vehicle definition: ${name}`);
      return builtin;
    }
    if (seen.has(name)) throw new Error(`Circular vehicle definition: ${name}`);
    seen.add(name);
    const { base, appearance: _appearance, slots: _slots, ...options } = recipe;
    const preset = parseVehiclePreset(
      mergeConfigurationLayers(this.resolveVehicle(base, seen), options, {
        id: `custom-jr-${this.scope}-${name}`,
      }),
    );
    this.vehicles.set(name, preset);
    return preset;
  }

  vehicleOptions(name: string): Record<string, unknown> {
    const recipe = this.importedVehicles.get(name) ?? this.definitions.vehicles?.[name];
    if (!recipe)
      return {
        appearance: 'auto',
        slots: defaultVehicleSlots,
      };
    return mergeConfigurationLayers(this.vehicleOptions(recipe.base), {
      appearance: recipe.appearance,
      slots: recipe.slots,
    });
  }

  /** Checkpoints restore values on existing registrations; host registration lifetime stays external. */
  captureState(): PlaygroundRegistryState {
    return cloneState({
      patches: this.patches,
      registrations: new Map(
        [...this.registrations]
          .filter((registration) => !registration.internal)
          .map((registration) => [registration.id, registration.spec]),
      ),
    });
  }

  restoreState(state: PlaygroundRegistryState) {
    const saved = cloneState(state);
    this.patches.clear();
    for (const [target, patch] of saved.patches) this.patches.set(target, patch);
    for (const registration of this.registrations) {
      const spec = saved.registrations.get(registration.id);
      if (spec) registration.spec = spec;
    }
    this.dirty = false;
    this.invalidate();
    this.refresh();
  }

  reset() {
    this.patches.clear();
    this.dirty = false;
    this.invalidate();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.observer?.disconnect();
    for (const name of ['input', 'change', 'focusin', 'focusout'])
      this.root.removeEventListener(name, this.pageStateChanged);
    this.records.clear();
    this.snapshot = Object.freeze([]);
    this.registrations.clear();
    this.patches.clear();
    this.listeners.clear();
    this.diagnosticListeners.clear();
    for (const kind of this.liquids.values()) disposeLiquid(kind);
    this.liquids.clear();
    this.vehicles.clear();
    this.importedVehicles.clear();
    this.importedLiquids.clear();
  }
}
