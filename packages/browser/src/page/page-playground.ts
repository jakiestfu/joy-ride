import {
  type Appearance,
  type DeepReadonly,
  mergeConfigurationLayers,
  NonSerializableDependencyError,
  PlaygroundHud,
  type PlaygroundHudSnapshot,
  PlaygroundRegistry,
  PlaygroundZones,
  PlaygroundObjectives,
  type ObjectiveSpec,
  type RouteSpec,
  type SlotNumber,
  validateVehicleConfiguration,
  validateVehiclePatch,
  type VehicleConfiguration,
  type VehiclePatch,
} from '@joy-ride/engine/playground';

import { PageDebris, type PageDebrisTarget } from './page-debris';
import type { PageTarget } from '../contracts';
import type { DebrisOptions } from '@joy-ride/engine/debris';
import { PageObjects } from './page-objects';
import { objectEventFromGame } from './object-events';
import { Simulation, magnitude, type Vec2 } from '@joy-ride/engine/simulation';
import {
  normalizeVehicleSlots,
  type VehicleEntity,
  type PickupEffectInput,
  type VehiclePreset,
  type VehicleSlots,
} from '@joy-ride/engine/vehicles';
import { type GameEvent, type GameWorld, snapshotGameEvent } from '@joy-ride/engine/engine';
import type { LiquidColorInput } from '@joy-ride/engine/physics';

declare global {
  interface DocumentEventMap {
    'joyride:reset': CustomEvent<null>;
  }
  interface HTMLElementEventMap {
    'joyride:reset': CustomEvent<null>;
  }
}

export type { VehicleConfiguration, VehiclePatch } from '@joy-ride/engine/playground';
export type VehicleSpawnOptions = VehicleConfiguration & { at?: PageTarget; angleDeg?: number };
export type VehicleHandle = {
  readonly id: string;
  readonly state: DeepReadonly<{
    id: string;
    vehicle: string;
    position: Vec2;
    speedMps: number;
    health: number;
    maxHealth: number;
    appearance: Appearance;
    slots: Readonly<VehicleSlots>;
  }>;
  update(patch: VehiclePatch): void;
  pickupEffect(input: PickupEffectInput): void;
  useSlot(slot: SlotNumber): boolean;
  startSlot(slot: SlotNumber): boolean;
  stopSlot(slot: SlotNumber): void;
  dispose(): void;
};

/** Browser-side orchestration. Physics stays in GameWorld; the registry owns authoring. */
export class PagePlayground {
  readonly zones: PlaygroundZones;
  readonly objectives: PlaygroundObjectives;
  readonly objects: PageObjects;
  private readonly hud: PlaygroundHud;
  private readonly debrisSources: PageDebris;
  private readonly handles = new Map<string, VehicleHandle>();
  private readonly ownedVehicles = new Set<string>();
  private readonly removedObjects = new Set<Element>();
  private readonly pendingEvents: GameEvent[] = [];
  private readonly unregister: (() => void)[] = [];
  private disposed = false;
  private serial = 0;

  constructor(
    readonly registry: PlaygroundRegistry,
    readonly world: GameWorld,
    private active = true,
  ) {
    this.zones = new PlaygroundZones(
      registry,
      undefined,
      (point) => world.renderer.documentFromViewport(point),
      (point) => world.renderer.viewportFromDocument(point),
      (id, input) =>
        world.vehicles.find((vehicle) => vehicle.id === id)?.pickupEffect.trigger(input),
      (point, amount) => world.awardPoints(point, amount),
    );
    try {
      this.objectives = new PlaygroundObjectives(registry, this.zones);
    } catch (error) {
      this.zones.dispose();
      throw error;
    }
    this.hud = new PlaygroundHud(registry);
    this.debrisSources = new PageDebris(
      world.renderer.debris,
      (point) => world.renderer.documentFromViewport(point),
      registry.root,
      (error, target) => registry.report(error, target),
    );
    this.objects = new PageObjects(registry, world.renderer, {
      reset: (id) => this.resetObject(id),
      remove: (id) => this.removeObject(id),
    });
    try {
      this.unregister.push(world.registerStateParticipant('registry', registry));
      this.unregister.push(world.registerStateParticipant('zones', this.zones));
      this.unregister.push(world.registerStateParticipant('objectives', this.objectives));
      this.unregister.push(world.registerStateParticipant('debris-sources', this.debrisSources));
      this.unregister.push(
        world.registerStateParticipant('removed-page-objects', {
          captureState: () => new Set(this.removedObjects),
          restoreState: (saved: Set<Element>) => {
            this.removedObjects.clear();
            for (const target of saved) this.removedObjects.add(target);
            this.objects.refresh();
          },
        }),
      );
      this.unregister.push(
        world.events.subscribe((event) => this.pendingEvents.push(snapshotGameEvent(event))),
      );
      this.sync();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private point(at?: PageTarget): Vec2 {
    if (typeof at === 'string') {
      const target = document.querySelector(at);
      if (!target) throw new Error(`Placement target not found: ${at}`);
      at = target;
    }
    if (at instanceof Element) {
      if (!at.isConnected) throw new Error('Placement target is not connected');
      const rect = at.getBoundingClientRect();
      const offset = this.world.renderer.virtualOffset();
      return {
        x: rect.left + rect.width / 2 + window.scrollX + offset.x,
        y: rect.top + rect.height / 2 + window.scrollY + offset.y,
      };
    }
    if (at) {
      if (!Number.isFinite(at.xPx) || !Number.isFinite(at.yPx))
        throw new RangeError('Placement must use finite document coordinates');
      return { x: at.xPx, y: at.yPx };
    }
    const focus = this.world.focusVehicle;
    return focus
      ? this.world.renderer.documentPoint(focus.sim.body.position)
      : { x: window.scrollX + window.innerWidth / 2, y: window.scrollY + window.innerHeight / 2 };
  }

  private vehicleConfiguration(input: VehicleConfiguration, current?: VehicleEntity) {
    for (const key of Object.keys(input))
      if (!['id', 'vehicle', 'appearance', 'slots'].includes(key))
        throw new TypeError(
          `Vehicle configuration does not support ${key}; decorate page elements with ride.bind instead`,
        );
    if (current && input.id !== undefined && input.id !== current.id)
      throw new Error('A live vehicle ID cannot change');
    const spec = validateVehicleConfiguration(
      mergeConfigurationLayers(
        { vehicle: input.vehicle, ...this.registry.vehicleOptions(input.vehicle) },
        input,
      ),
    );
    const preset =
      current?.sim.car.preset.id === spec.vehicle
        ? current.sim.car.preset
        : this.registry.resolveVehicle(spec.vehicle);
    const slots = structuredClone(spec.slots ?? {});
    for (const slot of Object.values(slots))
      if (slot && slot.action === 'eject') slot.liquid = this.registry.resolveLiquid(slot.liquid);
    return { spec, preset, slots: normalizeVehicleSlots(slots) };
  }

  private applyVehicle(
    vehicle: VehicleEntity,
    configuration: {
      spec: VehicleConfiguration;
      preset: VehiclePreset;
      slots: Readonly<VehicleSlots>;
    },
  ) {
    const { spec, preset, slots } = configuration;
    if (
      !this.world.configureVehicle(vehicle.id, {
        preset: preset !== vehicle.sim.car.preset ? preset : undefined,
        appearance: spec.appearance ?? 'auto',
        slots,
      })
    )
      throw new Error('Vehicle is unavailable');
    this.registry.root.dispatchEvent(
      new CustomEvent('joyride:vehicle:change', {
        bubbles: true,
        detail: { vehicle: this.vehicleHandle(vehicle).state },
      }),
    );
  }

  spawnVehicle(input: VehicleSpawnOptions): VehicleHandle {
    if (this.disposed) throw new Error('Playground is disposed');
    const { at, angleDeg = 0, ...raw } = input;
    const configuration = this.vehicleConfiguration(raw);
    if (!Number.isFinite(angleDeg)) throw new RangeError('Vehicle heading must be finite');
    const point = this.point(at);
    const { spec, preset } = configuration;
    let id = spec.id;
    if (!id)
      do {
        id = `jr-vehicle-${++this.serial}`;
      } while (this.world.getVehicle(id));
    const sim = new Simulation();
    sim.setPreset(preset);
    const vehicle = this.world.spawnVehicle({
      id,
      sim,
      control: { kind: 'parked' },
    });
    try {
      vehicle.sim.body.position = this.world.renderer.worldFromDocument(point);
      vehicle.sim.body.angle = (-angleDeg * Math.PI) / 180;
      this.ownedVehicles.add(vehicle.id);
      this.applyVehicle(vehicle, configuration);
      return this.vehicleHandle(vehicle);
    } catch (error) {
      this.ownedVehicles.delete(vehicle.id);
      this.handles.delete(vehicle.id);
      this.world.removeVehicle(vehicle.id);
      throw error;
    }
  }

  get player(): VehicleHandle | null {
    const vehicle = this.world.playerVehicle;
    return vehicle ? this.vehicleHandle(vehicle) : null;
  }

  getVehicle(id: string): VehicleHandle | null {
    const vehicle = this.world.getVehicle(id);
    return vehicle ? (this.handles.get(vehicle.id) ?? this.vehicleHandle(vehicle)) : null;
  }

  private vehicleName(vehicle: VehicleEntity): string {
    try {
      return this.registry.vehicleName(vehicle.sim.car.preset.id);
    } catch (error) {
      if (!(error instanceof NonSerializableDependencyError)) throw error;
      // A host-owned custom entity can still be inspected and patched. Portable
      // export separately rejects an entity with no recipe in this catalog.
      return vehicle.sim.car.preset.id;
    }
  }

  private vehicleHandle(initial: VehicleEntity): VehicleHandle {
    const id = initial.id;
    const previous = this.handles.get(id);
    if (previous) return previous;
    let released = false;
    const current = () => {
      const vehicle = this.world.getVehicle(id);
      if (this.disposed || released || !vehicle) throw new Error('Vehicle is unavailable');
      return vehicle;
    };
    const state = () => {
      const vehicle = current();
      const slots = structuredClone(vehicle.slots) as VehicleSlots;
      for (const slot of Object.values(slots))
        if (slot) {
          if (slot.action === 'eject') slot.liquid = this.registry.liquidName(slot.liquid);
          Object.freeze(slot);
        }
      return Object.freeze({
        id,
        vehicle: this.vehicleName(vehicle),
        position: Object.freeze({
          ...this.world.renderer.documentPoint(vehicle.sim.body.position),
        }),
        speedMps: magnitude(vehicle.sim.body.velocity),
        health: vehicle.sim.car.health,
        maxHealth: vehicle.sim.car.maxHealth,
        appearance: vehicle.appearance,
        slots: Object.freeze(slots),
      });
    };
    const handle: VehicleHandle = {
      id,
      get state() {
        return state();
      },
      update: (patch) => {
        validateVehiclePatch(patch);
        const vehicle = current();
        const base: VehicleConfiguration =
          patch.vehicle !== undefined
            ? { vehicle: patch.vehicle }
            : {
                vehicle: this.vehicleName(vehicle),
                appearance: vehicle.appearance,
                slots: vehicle.slots,
              };
        const next = validateVehicleConfiguration(mergeConfigurationLayers(base, patch));
        this.applyVehicle(vehicle, this.vehicleConfiguration(next, vehicle));
      },
      pickupEffect: (input) => current().pickupEffect.trigger(input),
      useSlot: (slot) => current().useSlot(slot),
      startSlot: (slot) => current().startSlot(slot),
      stopSlot: (slot) => current().stopSlot(slot),
      dispose: () => {
        if (released) return;
        released = true;
        if (!this.disposed) this.world.removeVehicle(id);
        this.ownedVehicles.delete(id);
        this.handles.delete(id);
      },
    };
    this.handles.set(id, handle);
    return handle;
  }

  debris(target: PageDebrisTarget, options: DebrisOptions = {}) {
    return this.debrisSources.add(target, options);
  }
  resetDebris(target: Element) {
    this.debrisSources.reset(target);
  }
  gustDebris(target: Element, velocity: { x: number; y: number }) {
    this.debrisSources.sync(this.registry.objects, true);
    this.debrisSources.gust(target, velocity);
  }

  pour(liquid: string, options: { at: PageTarget; amount?: number; color?: LiquidColorInput }) {
    if (this.disposed) throw new Error('Playground is disposed');
    this.world.renderer.addLiquid(this.registry.resolveLiquid(liquid), {
      ...options,
      at: this.world.renderer.worldFromDocument(this.point(options.at)),
    });
  }

  objective(id: string, spec: ObjectiveSpec) {
    return this.objectives.objective(id, spec);
  }

  route(id: string, spec: RouteSpec) {
    return this.zones.route(id, spec);
  }

  activate() {
    if (this.active || this.disposed) return;
    this.active = true;
    this.sync();
  }

  beginFrame() {
    if (this.active && !this.disposed) {
      this.objectives.sync();
      this.zones.beginFrame();
    }
  }

  sync() {
    if (!this.active || this.disposed) return;
    this.objectives.sync();
    this.debrisSources.sync(this.registry.objects);
  }

  step(seconds: number, active: boolean) {
    if (!this.active || this.disposed) return;
    this.zones.step(
      this.world.vehicles.map((vehicle) => ({
        id: vehicle.id,
        player: vehicle === this.world.playerVehicle,
        position: this.world.renderer.viewportFromDocument(
          this.world.renderer.documentPoint(vehicle.sim.body.position),
        ),
        speedMps: magnitude(vehicle.sim.body.velocity),
        velocityMps: { x: vehicle.sim.body.velocity.x, y: -vehicle.sim.body.velocity.y },
        angle: -vehicle.sim.body.angle,
        angularVelocity: -vehicle.sim.body.spin,
        pixelsPerMeter: this.world.renderer.documentScale(),
        mask: this.world.collisions.vehicleMask(vehicle.sim.car.preset, vehicle.damage),
        lengthPx: vehicle.sim.car.preset.geometry.lengthM * this.world.renderer.documentScale(),
        widthPx: vehicle.sim.car.preset.geometry.widthM * this.world.renderer.documentScale(),
      })),
      seconds,
      active,
    );
    this.flushObjectEvents();
    if (active) this.objectives.updateScore(this.world.points);
  }

  private flushObjectEvents() {
    const events = this.pendingEvents.splice(0);
    if (events.length) this.objects.refresh();
    for (const event of events) {
      const objectEvent = objectEventFromGame(this.registry, event);
      if (!objectEvent) continue;
      if (['crush', 'break', 'ignite'].includes(objectEvent.name))
        this.objectives.record(
          objectEvent.name as 'crush' | 'break' | 'ignite',
          objectEvent.detail.object,
          objectEvent.detail.vehicle?.id,
        );
      objectEvent.target.dispatchEvent(
        new CustomEvent(`joyride:object:${objectEvent.name}`, {
          bubbles: true,
          detail: objectEvent.detail,
        }),
      );
    }
  }

  present(snapshot: PlaygroundHudSnapshot) {
    if (!this.active || this.disposed) return;
    this.hud.update(snapshot);
  }

  resetObject(id: string) {
    if (this.disposed) return false;
    const object = this.registry.objects.find(
      (item) => item.id === id && item.spec.enabled !== false,
    );
    if (!object) return false;
    this.world.collisions.resetObject?.(id);
    this.zones.resetObject(object.target);
    this.debrisSources.reset(object.target);
    for (let i = this.pendingEvents.length - 1; i >= 0; i--)
      if (this.pendingEvents[i].element === object.target || this.pendingEvents[i].objectId === id)
        this.pendingEvents.splice(i, 1);
    this.objects.refresh();
    return true;
  }

  removeObject(id: string) {
    if (!this.resetObject(id)) return false;
    const object = this.registry.objects.find((item) => item.id === id)!;
    this.registry.update(object.target, { enabled: false });
    this.removedObjects.add(object.target);
    this.sync();
    return true;
  }

  reset() {
    if (this.disposed) return;
    this.pendingEvents.length = 0;
    this.zones.reset();
    this.objectives.reset();
    for (const target of this.removedObjects)
      if (this.registry.get(target)?.spec.enabled === false)
        this.registry.update(target, { enabled: true });
    this.removedObjects.clear();
    this.sync();
    this.world.resetScene();
    this.objects.refresh();
    this.registry.root.dispatchEvent(new CustomEvent('joyride:reset', { bubbles: true }));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.objectives.dispose();
    this.zones.dispose();
    this.hud.dispose();
    this.debrisSources.dispose();
    this.objects.dispose();
    for (const id of this.ownedVehicles) this.world.removeVehicle(id);
    this.ownedVehicles.clear();
    this.removedObjects.clear();
    this.handles.clear();
    this.pendingEvents.length = 0;
    for (const unregister of this.unregister) unregister();
  }
}
