import {
  measureStopZone,
  stopZoneContains,
  StopZoneGeometryFrame,
  type StopZoneBox,
} from '../../physics/zones/stop-zones';
import { convexContact, sweepConvex } from '../../physics/collision/convex-contact';
import { cloneState } from '../../state/clone-state';
import { readOnly } from '../../state/read-only';
import type { PickupEffectInput } from '../../vehicle/pickup-effect';
import type { Vec2 } from '../../vehicle/simulation';
import { pickupContact, type PickupVehicleGeometry } from './pickup-contact';
import { validateRouteSpec, type RouteSpec, type TriggerOptions } from '../config/schema';
import type { PlaygroundObject, PlaygroundRegistry } from '../bindings/registry';
import type { TriggerPhase } from '../config/contracts';
import type { ObjectiveHandle, ObjectiveSpec } from '../config/contracts';
import { validateObjectiveSpec } from '../config/objective-validation';
import { TriggerClasses, type TriggerClassesState } from './trigger-classes';
import {
  TriggerControls,
  triggerControlSelector,
  type TriggerControlsState,
} from './trigger-controls';

/** Position and angle use viewport pixels, X right/Y down, matching DOM zone geometry. */
export type ZoneVehicle = PickupVehicleGeometry & {
  id: string;
  player: boolean;
};
export type PlaygroundTriggerDetail = {
  object: PlaygroundObject;
  vehicle: { id: string };
  position: Vec2;
  speedMps: number;
  state: { inside: boolean; departed: boolean; stopped: boolean; phase: TriggerPhase };
};
declare global {
  interface HTMLElementEventMap {
    'joyride:trigger:change': CustomEvent<PlaygroundTriggerDetail>;
    'joyride:trigger:enter': CustomEvent<PlaygroundTriggerDetail>;
    'joyride:trigger:leave': CustomEvent<PlaygroundTriggerDetail>;
    'joyride:trigger:qualify': CustomEvent<PlaygroundTriggerDetail>;
    'joyride:trigger:stop': CustomEvent<PlaygroundTriggerDetail>;
  }
}
type Visit = {
  resetBlocked?: boolean;
  phase: TriggerPhase;
  inside: boolean;
  departed: boolean;
  qualified: boolean;
  dwell: number;
  routeDwell: Map<string, number>;
  position?: Vec2;
  angle?: number;
  targetPosition?: Vec2;
};
type Route = {
  id: string;
  spec: RouteSpec;
  target?: Element;
  visited: Map<string, Set<string>>;
  completed: Set<string>;
  objective?: boolean;
};
type Consumption = { value: string; priority: string };
type Visual = { original: string | null; applied: string };
export type PlaygroundZonesState = {
  visits: Map<Element, Map<string, Visit>>;
  credited: Map<Element, Set<string>>;
  routes: { id: string; visited: Map<string, Set<string>>; completed: Set<string> }[];
  consumed: Map<HTMLElement, Consumption>;
  visuals: Map<HTMLElement, Map<string, Visual>>;
  classes: TriggerClassesState;
  controls: TriggerControlsState;
};
export type PlaygroundRouteHandle = {
  readonly id: string;
  readonly state: readonly {
    vehicleId: string;
    completed: number;
    total: number;
    complete: boolean;
  }[];
  reset(): void;
  dispose(): void;
};
export type PlaygroundZoneGeometry = (target: Element) => StopZoneBox | null;
const groupAttributes = {
  route: {
    id: 'data-jr-route',
    order: 'data-jr-route-order',
    progress: 'data-jr-route-progress',
    event: 'data-jr-route-event',
  },
  objective: {
    id: 'data-jr-objective',
    order: 'data-jr-objective-order',
    progress: 'data-jr-objective-progress',
    event: 'data-jr-objective-event',
  },
};
const presets: Record<string, TriggerOptions> = {
  click: { action: 'click' },
  check: { action: 'check' },
  toggle: { action: 'toggle' },
  pickup: { repeat: 'scene', consume: true },
  parking: { when: 'stop', dwellSeconds: 0.45, maxSpeedMps: 0.25, containment: 'center' },
};
function options(object: PlaygroundObject): TriggerOptions {
  const trigger = object.spec.trigger;
  const value =
    typeof trigger === 'string' ? { preset: trigger } : typeof trigger === 'object' ? trigger : {};
  return {
    when: 'enter',
    action: 'event',
    repeat: 'visit',
    vehicles: 'player',
    ...presets[value.preset ?? ''],
    ...value,
  };
}
const stopIds = (route: Route) =>
  route.spec.stops.map((stop) => (typeof stop === 'string' ? stop : stop.target));
const freshVisit = (): Visit => ({
  phase: 'idle',
  inside: false,
  departed: false,
  qualified: false,
  dwell: 0,
  routeDwell: new Map(),
});
const vertices = (box: StopZoneBox) => [
  { x: box.center.x - box.halfX.x - box.halfY.x, y: box.center.y - box.halfX.y - box.halfY.y },
  { x: box.center.x + box.halfX.x - box.halfY.x, y: box.center.y + box.halfX.y - box.halfY.y },
  { x: box.center.x + box.halfX.x + box.halfY.x, y: box.center.y + box.halfX.y + box.halfY.y },
  { x: box.center.x - box.halfX.x + box.halfY.x, y: box.center.y - box.halfX.y + box.halfY.y },
];
function carBox(vehicle: ZoneVehicle): StopZoneBox {
  const c = Math.cos(vehicle.angle),
    s = Math.sin(vehicle.angle);
  return {
    center: vehicle.position,
    halfX: { x: (c * vehicle.lengthPx) / 2, y: (s * vehicle.lengthPx) / 2 },
    halfY: { x: (-s * vehicle.widthPx) / 2, y: (c * vehicle.widthPx) / 2 },
  };
}
function expanded(box: StopZoneBox, margin: number): StopZoneBox {
  const x = Math.hypot(box.halfX.x, box.halfX.y),
    y = Math.hypot(box.halfY.x, box.halfY.y);
  return {
    center: box.center,
    halfX: { x: box.halfX.x * (1 + margin / x), y: box.halfX.y * (1 + margin / x) },
    halfY: { x: box.halfY.x * (1 + margin / y), y: box.halfY.y * (1 + margin / y) },
  };
}
const qualifies = (
  config: TriggerOptions,
  inside: boolean,
  entered: boolean,
  departed: boolean,
  dwell: number,
) =>
  (!config.requireExit || departed) &&
  (config.when === 'stop' ? inside && dwell >= (config.dwellSeconds ?? 0.45) : entered);
const dwellTime = (
  previous: number,
  config: TriggerOptions,
  inside: boolean,
  speed: number,
  seconds: number,
) => (inside && Math.abs(speed) <= (config.maxSpeedMps ?? 0.25) ? previous + seconds : 0);

/** Detection, qualification, route progress and actions share one scene clock and registry. */
export class PlaygroundZones {
  private readonly stateClasses = new TriggerClasses();
  private readonly controls = new TriggerControls();
  private readonly visits = new Map<Element, Map<string, Visit>>();
  private readonly credited = new Map<Element, Set<string>>();
  private readonly consumed = new Map<HTMLElement, Consumption>();
  private readonly visuals = new Map<HTMLElement, Map<string, Visual>>();
  private readonly routes = new Map<string, Route>();
  private readonly reservedObjectives = new Set<string>();
  private readonly declarations = new Map<Element, { id: string; signature: string }>();
  private readonly definitionRoutes = new Set<string>();
  private readonly listeners = new Set<(name: string, detail: Record<string, unknown>) => void>();
  private readonly missing = new Set<string>();
  private frameGeometry: Map<Element, StopZoneBox | null> | null = null;
  private defaultGeometryFrame: StopZoneGeometryFrame | undefined;
  private dirty = true;
  private disposed = false;
  private readonly unsubscribe: () => void;

  constructor(
    readonly registry: PlaygroundRegistry,
    private readonly measure?: PlaygroundZoneGeometry,
    private readonly publicPosition: (point: Vec2) => Vec2 = (point) => ({ ...point }),
    private readonly localPosition: (point: Vec2) => Vec2 = (point) => ({ ...point }),
    private readonly pickup?: (vehicleId: string, input: PickupEffectInput) => void,
    private readonly awardPoints?: (point: Vec2, amount: number) => void,
  ) {
    this.unsubscribe = registry.subscribe(() => {
      this.dirty = true;
    });
    for (const [id, spec] of Object.entries(registry.definitions.routes ?? {})) {
      this.definitionRoutes.add(id);
      this.route(id, spec);
    }
    for (const [id, spec] of Object.entries(registry.definitions.objectives ?? {}))
      if ('steps' in spec) {
        this.definitionRoutes.add(id);
        this.objective(id, spec as Extract<ObjectiveSpec, { steps: unknown }>);
      }
  }

  onEvent(listener: (name: string, detail: Record<string, unknown>) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** One DOM geometry snapshot is shared by every fixed step in a presentation frame. */
  beginFrame() {
    if (this.disposed) return;
    this.frameGeometry ??= new Map();
    this.frameGeometry.clear();
    if (!this.measure) this.defaultGeometryFrame = new StopZoneGeometryFrame();
  }

  /** Placement is discontinuous: retain progress, but never sweep through the old path. */
  relocateVehicle(vehicleId: string) {
    for (const visits of this.visits.values()) {
      const previous = visits.get(vehicleId);
      if (previous)
        visits.set(vehicleId, {
          ...previous,
          inside: false,
          qualified: false,
          position: undefined,
          angle: undefined,
          targetPosition: undefined,
          dwell: 0,
          routeDwell: new Map(),
        });
    }
  }

  private geometry(target: Element): StopZoneBox | null {
    const measure = () =>
      this.measure
        ? this.measure(target)
        : target instanceof HTMLElement
          ? measureStopZone(target, this.defaultGeometryFrame)
          : null;
    if (!this.frameGeometry) return measure();
    if (!this.frameGeometry.has(target)) this.frameGeometry.set(target, measure());
    return this.frameGeometry.get(target)!;
  }

  /** DOM routes stay in host markup; catalog routes already live in exported definitions. */
  exportRoutes(): Readonly<Record<string, RouteSpec>> {
    if (this.disposed) throw new Error('Playground is disposed');
    return Object.fromEntries(
      [...this.routes]
        .filter(
          ([id, route]) => !route.objective && !route.target && !this.definitionRoutes.has(id),
        )
        .map(([id, route]) => [id, structuredClone(route.spec)]),
    );
  }

  hasObjective(id: string) {
    return this.routes.has(id) || this.reservedObjectives.has(id);
  }
  reserveObjective(id: string) {
    if (this.disposed) throw new Error('Playground is disposed');
    if (!id.trim()) throw new Error('Objective needs an ID');
    if (this.hasObjective(id)) throw new Error(`Objective already exists: ${id}`);
    this.reservedObjectives.add(id);
  }
  releaseObjective(id: string) {
    this.reservedObjectives.delete(id);
  }
  syncObjectives() {
    if (!this.disposed)
      this.sync(
        this.registry.objects.filter(
          (object) => object.spec.enabled !== false && object.spec.trigger,
        ),
      );
  }
  exportObjectives(): Readonly<Record<string, ObjectiveSpec>> {
    return Object.fromEntries(
      [...this.routes]
        .filter(([id, route]) => route.objective && !route.target && !this.definitionRoutes.has(id))
        .map(([id, route]) => {
          const { stops, ...options } = route.spec;
          return [id, { ...structuredClone(options), steps: structuredClone(stops) }];
        }),
    );
  }
  objective(
    id: string,
    input: Extract<ObjectiveSpec, { steps: unknown }>,
    target?: Element,
  ): ObjectiveHandle {
    const spec = validateObjectiveSpec(input) as Extract<ObjectiveSpec, { steps: unknown }>;
    const { steps, ...options } = spec;
    const handle = this.route(
      id,
      { ...options, progress: options.progress ?? 'scene', stops: steps },
      target,
      true,
    );
    return {
      id,
      get state() {
        if (!handle.state.length && (options.progress ?? 'scene') === 'scene')
          return Object.freeze([
            Object.freeze({
              vehicleId: 'scene',
              current: 0,
              target: steps.length,
              complete: false,
            }),
          ]);
        return Object.freeze(
          handle.state.map(({ vehicleId, completed, total, complete }) =>
            Object.freeze({ vehicleId, current: completed, target: total, complete }),
          ),
        );
      },
      reset: () => handle.reset(),
      dispose: () => handle.dispose(),
    };
  }

  private emit(name: string, detail: Record<string, unknown>, target?: Element) {
    // Snapshot mutable visit data, while retaining the registry's immutable identity.
    // Checkpoint cloning intentionally copies canvases, so keep the object's host
    // target outside that copier rather than changing event target identity.
    const { object, ...data } = detail;
    const payload = readOnly({
      ...cloneState(data),
      ...(object ? { object } : {}),
      ...('position' in detail ? { position: this.publicPosition(detail.position as Vec2) } : {}),
    });
    (target ?? this.registry.root).dispatchEvent(
      new CustomEvent(`joyride:${name}`, { bubbles: true, detail: payload }),
    );
    for (const listener of this.listeners) {
      try {
        listener(name, payload);
      } catch (error) {
        this.registry.report(error, target);
      }
    }
  }

  route(id: string, input: RouteSpec, target?: Element, objective = false): PlaygroundRouteHandle {
    if (this.disposed) throw new Error('Playground is disposed');
    if (!id.trim()) throw new Error('Route needs an ID');
    if (this.hasObjective(id)) throw new Error(`Objective already exists: ${id}`);
    const spec = validateRouteSpec(input);
    const route: Route = { id, spec, target, objective, visited: new Map(), completed: new Set() };
    this.routes.set(id, route);
    let disposed = false;
    return {
      id,
      get state() {
        return [...route.visited].map(([vehicleId, visits]) =>
          Object.freeze({
            vehicleId,
            completed: visits.size,
            total: spec.stops.length,
            complete: visits.size === spec.stops.length,
          }),
        );
      },
      reset: () => {
        if (!disposed) this.resetRoute(route);
      },
      dispose: () => {
        if (!disposed) this.routes.delete(id);
        disposed = true;
      },
    };
  }

  private sync(objects: readonly PlaygroundObject[]) {
    if (!this.dirty) return;
    this.dirty = false;
    const roots = [...this.registry.root.querySelectorAll('[data-jr-route]')];
    if (this.registry.root instanceof Element && this.registry.root.matches('[data-jr-route]'))
      roots.unshift(this.registry.root);
    roots.push(
      ...[...this.registry.root.querySelectorAll('[data-jr-objective]')].filter(
        (root) => root.getAttribute('data-jr-objective-type') === null,
      ),
    );
    if (
      this.registry.root instanceof Element &&
      this.registry.root.matches('[data-jr-objective]') &&
      this.registry.root.getAttribute('data-jr-objective-type') === null
    )
      roots.unshift(this.registry.root);
    // A keyed framework replacement may reuse the route ID in the same update.
    for (const [root, declaration] of this.declarations)
      if (!roots.includes(root)) {
        this.routes.delete(declaration.id);
        this.declarations.delete(root);
        this.missing.delete(declaration.id);
      }
    for (const root of roots) {
      try {
        const objective = root.getAttribute('data-jr-objective') !== null;
        const attribute = objective ? groupAttributes.objective : groupAttributes.route;
        const id = root.getAttribute(attribute.id) ?? '';
        const previous = this.declarations.get(root);
        const stopObjects = objects.filter(
          (object) =>
            root.contains(object.target) &&
            (() => {
              const current = object.target.closest('[data-jr-objective]');
              const legacy = object.target.closest('[data-jr-route]');
              return (
                (current && legacy
                  ? current.contains(legacy)
                    ? legacy
                    : current
                  : (current ?? legacy)) === root
              );
            })(),
        );
        if (!stopObjects.length) continue;
        const stops = stopObjects.map((object) => object.id);
        const order = root.getAttribute(attribute.order) ?? 'ordered';
        const progress = root.getAttribute(attribute.progress) ?? (objective ? 'scene' : 'vehicle');
        const event = root.getAttribute(attribute.event) ?? undefined;
        // Active runs retain their membership until an explicit route reset/reconfiguration.
        const existing = previous && this.routes.get(previous.id);
        const activeStops = existing && existing.visited.size ? stopIds(existing) : stops;
        const spec = validateRouteSpec({ order, progress, event, stops: activeStops });
        const signature = JSON.stringify({ id, spec });
        if (previous?.signature === signature) continue;
        if (this.hasObjective(id) && previous?.id !== id)
          throw new Error(`Objective already exists: ${id}`);
        if (previous) {
          const old = this.routes.get(previous.id);
          if (old) this.resetRoute(old);
          this.routes.delete(previous.id);
        }
        this.route(id, spec, root, objective);
        this.declarations.set(root, { id, signature });
      } catch (error) {
        this.registry.report(error, root);
      }
    }
    const targets = new Set(objects.map((object) => object.target));
    const controls = new Set<HTMLElement>();
    for (const object of objects) {
      const config = options(object);
      if (config.action === 'event') continue;
      try {
        const target = this.actionTarget(object.target, config);
        const control = this.controlTarget(target);
        if (control) controls.add(control);
      } catch (error) {
        this.registry.report(error, object.target);
      }
    }
    this.controls.sync(controls);
    for (const target of this.visits.keys())
      if (!targets.has(target)) {
        this.visits.delete(target);
        this.credited.delete(target);
        this.restore(target);
      }
  }

  private eligible(
    route: Route,
    object: PlaygroundObject,
    vehicle: ZoneVehicle,
    objects: readonly PlaygroundObject[],
  ) {
    const scope = route.spec.progress === 'scene' ? 'scene' : vehicle.id;
    const visits = route.visited.get(scope) ?? new Set<string>();
    const ids = stopIds(route);
    if (!ids.includes(object.id)) return false;
    if (ids.some((id) => !objects.some((candidate) => candidate.id === id))) {
      if (!this.missing.has(route.id)) {
        this.missing.add(route.id);
        this.registry.report(
          new Error(`Route ${route.id} is waiting for a missing or disabled stop`),
          route.target,
        );
      }
      return false;
    }
    this.missing.delete(route.id);
    return !visits.has(object.id) && (route.spec.order === 'any' || ids[visits.size] === object.id);
  }

  step(vehicles: readonly ZoneVehicle[], seconds: number, active = true) {
    if (this.disposed) return;
    const elapsed = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const objects = this.registry.objects.filter(
      (object) => object.spec.trigger && object.spec.enabled !== false,
    );
    this.sync(objects);
    const vehicleIds = new Set(vehicles.map((vehicle) => vehicle.id));
    const samples: {
      object: PlaygroundObject;
      config: TriggerOptions;
      target: HTMLElement;
      vehicle: ZoneVehicle;
      visits: Map<string, Visit>;
      previous: Visit;
      inside: boolean;
      crossed: boolean;
      entered: boolean;
      outside: boolean;
      departed: boolean;
      arrival: number;
      pickupAngle: number;
      pickupSpeed: number;
      pickupOrigin?: Vec2;
      targetPosition: Vec2;
    }[] = [];
    for (const object of objects) {
      const config = options(object),
        target = object.target;
      if (!(target instanceof HTMLElement)) continue;
      let visits = this.visits.get(target);
      if (!visits) this.visits.set(target, (visits = new Map()));
      for (const id of visits.keys()) if (!vehicleIds.has(id)) visits.delete(id);
      const box = this.geometry(target);
      for (const vehicle of vehicles) {
        const previous = visits.get(vehicle.id) ?? freshVisit();
        const permitted = config.vehicles === 'all' || vehicle.player;
        if (!active || !box || !permitted || config.suspended) {
          const next: Visit = {
            ...previous,
            phase:
              !permitted || config.suspended || !box
                ? 'idle'
                : previous.phase === 'dwelling'
                  ? 'entered'
                  : previous.phase,
            inside: !box ? false : previous.inside,
            dwell: 0,
            routeDwell: new Map(),
            position: this.publicPosition(vehicle.position),
            angle: vehicle.angle,
            targetPosition: box ? this.publicPosition(box.center) : undefined,
          };
          visits.set(vehicle.id, next);
          if (next.phase !== previous.phase || next.inside !== previous.inside)
            this.emit(
              'trigger:change',
              {
                object,
                vehicle: { id: vehicle.id },
                position: vehicle.position,
                speedMps: vehicle.speedMps,
                state: {
                  inside: next.inside,
                  departed: next.departed,
                  stopped: next.qualified,
                  phase: next.phase,
                },
              },
              target,
            );
          continue;
        }
        const body = carBox(vehicle),
          polygon = vertices(box);
        // Pose history uses stable document coordinates; scrolling is not travel.
        const previousPosition = previous.position && this.localPosition(previous.position);
        const pickup =
          config.preset === 'pickup'
            ? pickupContact(
                vehicle,
                box,
                previousPosition
                  ? {
                      position: previousPosition,
                      angle: previous.angle ?? vehicle.angle,
                      target:
                        previous.targetPosition && this.localPosition(previous.targetPosition),
                    }
                  : undefined,
                elapsed,
              )
            : undefined;
        const silhouetteOverlap =
          pickup && (!config.containment || config.containment === 'overlap');
        const inside = silhouetteOverlap
          ? pickup.inside
          : config.containment === 'center'
            ? stopZoneContains(box, vehicle.position)
            : config.containment === 'full'
              ? vertices(body).every((point) => stopZoneContains(box, point))
              : !!convexContact(vertices(body), polygon);
        const radius =
          config.containment === 'center'
            ? 0
            : config.containment === 'full'
              ? -Math.hypot(vehicle.lengthPx, vehicle.widthPx) / 2
              : vehicle.widthPx / 2;
        const moved =
          previousPosition &&
          Math.hypot(
            vehicle.position.x - previousPosition.x,
            vehicle.position.y - previousPosition.y,
          ) > 0.001;
        const crossing = silhouetteOverlap
          ? (pickup.contact?.fraction ?? null)
          : moved
            ? sweepConvex(previousPosition!, vehicle.position, radius, polygon)
            : null;
        const crossed = !inside && !previous.inside && crossing !== null;
        const entered = !previous.inside && (inside || crossed);
        const outside =
          config.containment === 'center'
            ? !stopZoneContains(box, vehicle.position, config.exitMarginPx ?? 20)
            : !convexContact(vertices(body), vertices(expanded(box, config.exitMarginPx ?? 20)));
        // A reset must not immediately collect a restored pickup or complete a
        // parking spot again beneath a stationary vehicle. Leave before rearming.
        if (previous.resetBlocked) {
          if (outside)
            visits.set(vehicle.id, {
              ...freshVisit(),
              departed: true,
              position: this.publicPosition(vehicle.position),
              angle: vehicle.angle,
              targetPosition: this.publicPosition(box.center),
            });
          continue;
        }
        const arrival = previous.inside ? 0 : (crossing ?? 1);
        const pickupAngle = pickup?.contact?.angle ?? 0;
        const pickupSpeed = pickup?.contact?.velocity ?? vehicle.speedMps;
        samples.push({
          object,
          config,
          target,
          vehicle,
          visits,
          previous,
          inside,
          crossed,
          entered,
          outside,
          departed: previous.departed || outside,
          arrival,
          pickupAngle,
          pickupSpeed,
          pickupOrigin: pickup?.contact?.origin,
          targetPosition: box.center,
        });
      }
    }
    // Route order follows travel order, including several narrow zones crossed in one step.
    samples.sort((a, b) => a.arrival - b.arrival);
    for (const sample of samples) {
      const {
        object,
        config,
        target,
        vehicle,
        visits,
        previous,
        inside,
        crossed,
        entered,
        outside,
        departed,
      } = sample;
      const members = [...this.routes.values()].filter((route) =>
        stopIds(route).includes(object.id),
      );
      const dwell = dwellTime(previous.dwell, config, inside, vehicle.speedMps, elapsed);
      const detail = {
        object,
        vehicle: { id: vehicle.id },
        position: { ...vehicle.position },
        speedMps: vehicle.speedMps,
        state: {
          inside,
          departed,
          stopped: previous.qualified,
          phase: entered ? ('entered' as TriggerPhase) : previous.phase,
        },
      };
      if (entered) this.emit('trigger:enter', detail, target);
      const eligible = members.filter((route) => this.eligible(route, object, vehicle, objects));
      const routeDwell = new Map(previous.routeDwell);
      const ready = eligible.filter((route) => {
        const stop = route.spec.stops.find(
          (stop) => (typeof stop === 'string' ? stop : stop.target) === object.id,
        )!;
        const condition = typeof stop === 'string' ? config : { ...config, ...stop };
        const time = dwellTime(
          previous.routeDwell.get(route.id) ?? 0,
          condition,
          inside,
          vehicle.speedMps,
          elapsed,
        );
        routeDwell.set(route.id, time);
        return qualifies(condition, inside, entered, departed, time);
      });
      for (const id of routeDwell.keys())
        if (!eligible.some((route) => route.id === id)) routeDwell.delete(id);
      const credits = this.credited.get(target) ?? new Set<string>();
      this.credited.set(target, credits);
      const creditId = config.repeat === 'scene' ? 'scene' : vehicle.id;
      const canRepeat = config.repeat === 'visit' ? !previous.qualified : !credits.has(creditId);
      let qualified = outside ? false : previous.qualified;
      let succeeded = false;
      const shouldAct =
        (members.length ? ready.length > 0 : qualifies(config, inside, entered, departed, dwell)) &&
        canRepeat;
      try {
        let accepted = true;
        if (shouldAct) {
          accepted = this.action(target, config);
          if (accepted) {
            succeeded = true;
            credits.add(creditId);
            qualified = !outside;
            detail.state.stopped = qualified;
            detail.state.phase = 'success';
            const stopped = members.length
              ? ready.some((route) => {
                  const stop = route.spec.stops.find(
                    (stop) => (typeof stop === 'string' ? stop : stop.target) === object.id,
                  )!;
                  return (
                    (typeof stop === 'string' ? config.when : (stop.when ?? config.when)) === 'stop'
                  );
                })
              : config.when === 'stop';
            if (config.preset === 'pickup') {
              if (object.spec.pickupEffectColor)
                this.pickup?.(vehicle.id, {
                  color: object.spec.pickupEffectColor,
                  angle: sample.pickupAngle,
                  origin: sample.pickupOrigin,
                  velocity: sample.pickupSpeed,
                });
            }
            const points = object.spec.points ?? 0;
            if (points > 0 && (config.preset === 'pickup' || stopped))
              this.awardPoints?.(this.publicPosition(sample.targetPosition), points);
            this.emit('trigger:qualify', detail, target);
            if (stopped) this.emit('trigger:stop', detail, target);
            if (config.event) this.emit(config.event, detail, target);
            if (config.consume && !this.consumed.has(target)) {
              this.consumed.set(target, {
                value: target.style.getPropertyValue('visibility'),
                priority: target.style.getPropertyPriority('visibility'),
              });
              target.style.setProperty('visibility', 'hidden');
            }
          }
        }
        if (accepted) for (const route of ready) this.credit(route, object, vehicle, detail);
      } catch (error) {
        this.registry.report(error, target);
      }
      const completed = members.some((route) =>
        route.visited.get(route.spec.progress === 'scene' ? 'scene' : vehicle.id)?.has(object.id),
      );
      const dwelling =
        canRepeat &&
        inside &&
        (members.length
          ? eligible.some((route) => {
              const stop = route.spec.stops.find(
                (stop) => (typeof stop === 'string' ? stop : stop.target) === object.id,
              )!;
              const condition = typeof stop === 'string' ? config : { ...config, ...stop };
              const time = routeDwell.get(route.id) ?? 0;
              return (
                condition.when === 'stop' &&
                time > 0 &&
                time < (condition.dwellSeconds ?? 0.45) &&
                (!condition.requireExit || departed)
              );
            })
          : config.when === 'stop' &&
            dwell > 0 &&
            dwell < (config.dwellSeconds ?? 0.45) &&
            (!config.requireExit || departed));
      const phase: TriggerPhase =
        succeeded ||
        completed ||
        (config.repeat !== 'visit' && credits.has(creditId)) ||
        (previous.phase === 'success' && !entered)
          ? 'success'
          : dwelling
            ? 'dwelling'
            : inside
              ? 'entered'
              : 'idle';
      detail.state.phase = phase;
      if ((!inside && previous.inside) || crossed) this.emit('trigger:leave', detail, target);
      visits.set(vehicle.id, {
        phase,
        inside,
        departed,
        qualified,
        dwell,
        routeDwell,
        position: this.publicPosition(vehicle.position),
        angle: vehicle.angle,
        targetPosition: this.publicPosition(sample.targetPosition),
      });
      detail.state.stopped = qualified;
      if (
        inside !== previous.inside ||
        departed !== previous.departed ||
        qualified !== previous.qualified ||
        phase !== previous.phase
      )
        this.emit('trigger:change', detail, target);
    }
    // Project once per target, so several vehicles never fight over its classes.
    const completedStops = new Set<string>();
    for (const route of this.routes.values())
      for (const visited of route.visited.values())
        for (const id of visited) completedStops.add(id);
    for (const object of objects) {
      const target = object.target;
      if (!(target instanceof HTMLElement)) continue;
      const config = options(object);
      const visits = [...(this.visits.get(target)?.values() ?? [])];
      const completed =
        completedStops.has(object.id) ||
        (config.repeat !== 'visit' && !!this.credited.get(target)?.size);
      const phase: TriggerPhase =
        completed || visits.some((visit) => visit.phase === 'success')
          ? 'success'
          : visits.some((visit) => visit.phase === 'dwelling')
            ? 'dwelling'
            : visits.some((visit) => visit.phase === 'entered')
              ? 'entered'
              : 'idle';
      this.visual(target, 'data-jr-trigger-state', phase);
      this.visual(
        target,
        'data-jr-trigger-departed',
        String(visits.some((visit) => visit.departed)),
      );
      this.stateClasses.apply(target, config, phase);
    }
  }

  private credit(
    route: Route,
    object: PlaygroundObject,
    vehicle: ZoneVehicle,
    detail: Record<string, unknown>,
  ) {
    const scope = route.spec.progress === 'scene' ? 'scene' : vehicle.id;
    const visited = route.visited.get(scope) ?? new Set<string>();
    visited.add(object.id);
    route.visited.set(scope, visited);
    const complete = visited.size === route.spec.stops.length;
    const routeDetail = {
      ...detail,
      route: { id: route.id, completed: visited.size, total: route.spec.stops.length, complete },
    };
    this.emit('route:progress', routeDetail, route.target);
    const objectiveDetail = {
      ...detail,
      objective: {
        id: route.id,
        type: 'steps',
        current: visited.size,
        target: route.spec.stops.length,
        complete,
      },
    };
    this.emit('objective:progress', objectiveDetail, route.target);
    if (complete && !route.completed.has(scope)) {
      route.completed.add(scope);
      this.emit('route:complete', routeDetail, route.target);
      this.emit('objective:complete', objectiveDetail, route.target);
      if (route.spec.event)
        this.emit(route.spec.event, route.objective ? objectiveDetail : routeDetail, route.target);
    }
  }

  private actionTarget(zone: Element, config: TriggerOptions): HTMLElement {
    let target: Element = zone;
    if (config.target) {
      const matches = [...this.registry.root.querySelectorAll(config.target)];
      if (this.registry.root instanceof Element && this.registry.root.matches(config.target))
        matches.unshift(this.registry.root);
      if (matches.length !== 1)
        throw new Error('Trigger action target must resolve to exactly one element');
      target = matches[0];
    }
    if (!(target instanceof HTMLElement))
      throw new Error('Trigger action target must support native activation');
    return target;
  }

  private controlTarget(target: HTMLElement): HTMLElement | null {
    const control = target.matches(triggerControlSelector)
      ? target
      : target.querySelector(triggerControlSelector);
    return control instanceof HTMLElement ? control : null;
  }

  private action(zone: HTMLElement, config: TriggerOptions): boolean {
    if (config.action === 'event') return true;
    const target = this.actionTarget(zone, config);
    if (target.matches(':disabled,[aria-disabled="true"]')) return false;
    if (config.action === 'click') {
      target.click();
      return true;
    }
    const control = this.controlTarget(target);
    if (!(control instanceof HTMLElement))
      throw new Error('Checkbox action needs a checkbox or switch target');
    if (control.matches(':disabled,[aria-disabled="true"]')) return false;
    const checked =
      control instanceof HTMLInputElement
        ? control.checked
        : control.getAttribute('aria-checked') === 'true';
    if (config.action === 'toggle' || checked !== (config.action === 'check')) control.click();
    return true;
  }

  private visual(target: HTMLElement, name: string, value: string) {
    let values = this.visuals.get(target);
    if (!values) this.visuals.set(target, (values = new Map()));
    const previous = values.get(name);
    if (previous?.applied === value) return;
    if (!previous) values.set(name, { original: target.getAttribute(name), applied: value });
    else previous.applied = value;
    if (target.getAttribute(name) !== value) target.setAttribute(name, value);
  }

  captureState(): PlaygroundZonesState {
    return cloneState({
      visits: this.visits,
      credited: this.credited,
      routes: [...this.routes].map(([id, route]) => ({
        id,
        visited: route.visited,
        completed: route.completed,
      })),
      consumed: this.consumed,
      visuals: this.visuals,
      classes: this.stateClasses.captureState(),
      controls: this.controls.captureState(),
    });
  }

  restoreState(state: PlaygroundZonesState) {
    const saved = cloneState(state);
    this.reset();
    this.visits.clear();
    for (const [target, visits] of saved.visits) this.visits.set(target, visits);
    for (const [target, credits] of saved.credited) this.credited.set(target, credits);
    for (const entry of saved.routes) {
      const route = this.routes.get(entry.id);
      if (route) {
        route.visited = entry.visited;
        route.completed = entry.completed;
      }
    }
    for (const [target, original] of saved.consumed) {
      this.consumed.set(target, original);
      target.style.setProperty('visibility', 'hidden');
    }
    for (const [target, values] of saved.visuals) {
      this.visuals.set(target, values);
      for (const [name, visual] of values) target.setAttribute(name, visual.applied);
    }
    this.stateClasses.restoreState(saved.classes);
    this.controls.restoreState(saved.controls);
  }

  private restore(target: Element) {
    if (!(target instanceof HTMLElement)) return;
    this.stateClasses.restore(target);
    const original = this.consumed.get(target);
    if (original && target.style.visibility === 'hidden') {
      if (original.value) target.style.setProperty('visibility', original.value, original.priority);
      else target.style.removeProperty('visibility');
    }
    this.consumed.delete(target);
    for (const [name, visual] of this.visuals.get(target) ?? [])
      if (target.getAttribute(name) === visual.applied) {
        if (visual.original === null) target.removeAttribute(name);
        else target.setAttribute(name, visual.original);
      }
    this.visuals.delete(target);
  }

  private resetRoute(route: Route) {
    route.visited.clear();
    route.completed.clear();
    this.missing.delete(route.id);
    for (const object of this.registry.objects)
      if (stopIds(route).includes(object.id)) {
        this.visits.delete(object.target);
        this.credited.delete(object.target);
        this.restore(object.target);
      }
  }

  /** Reset one trigger without disturbing other pickups or route stops. */
  resetObject(target: Element) {
    const visits = this.visits.get(target);
    this.restore(target);
    this.credited.delete(target);

    const blocked = new Map<string, Visit>();
    for (const [id, visit] of visits ?? [])
      if (visit.inside) blocked.set(id, { ...freshVisit(), inside: true, resetBlocked: true });
    if (blocked.size) this.visits.set(target, blocked);
    else this.visits.delete(target);
    const object = this.registry.get(target);
    if (object?.spec.trigger) {
      const control = this.controlTarget(this.actionTarget(target, options(object)));
      if (control) this.controls.resetTarget(control);
    }
    if (object)
      for (const route of this.routes.values()) {
        if (!stopIds(route).includes(object.id)) continue;
        for (const visited of route.visited.values()) visited.delete(object.id);
        route.completed.clear();
        this.missing.delete(route.id);
      }
    this.frameGeometry?.clear();
  }

  reset() {
    const occupied = new Map<Element, Map<string, Visit>>();
    for (const [target, visits] of this.visits) {
      const blocked = new Map<string, Visit>();
      for (const [id, visit] of visits)
        if (visit.inside) blocked.set(id, { ...freshVisit(), inside: true, resetBlocked: true });
      if (blocked.size) occupied.set(target, blocked);
    }
    this.stateClasses.reset();
    this.controls.reset();
    this.frameGeometry?.clear();
    if (this.defaultGeometryFrame) this.defaultGeometryFrame = new StopZoneGeometryFrame();
    for (const target of new Set([
      ...this.visits.keys(),
      ...this.consumed.keys(),
      ...this.visuals.keys(),
    ]))
      this.restore(target);
    this.visits.clear();
    for (const [target, visits] of occupied) this.visits.set(target, visits);
    this.credited.clear();
    this.missing.clear();
    for (const route of this.routes.values()) {
      route.visited.clear();
      route.completed.clear();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.reset();
    this.controls.dispose();
    this.visits.clear();
    this.disposed = true;
    this.unsubscribe();
    this.routes.clear();
    this.reservedObjectives.clear();
    this.declarations.clear();
    this.definitionRoutes.clear();
    this.listeners.clear();
    this.frameGeometry = null;
    this.defaultGeometryFrame = undefined;
  }
}
