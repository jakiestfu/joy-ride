import type { SceneGeometry } from './scene-geometry';
import type { Renderer } from '../rendering/renderer';
import type { Vec2 } from '../vehicle/simulation';
import { snapshotFireSource, type FireSource } from '../physics/combustion/fire-transfer';
import { cloneState } from '../state/clone-state';

const liquidHeatInterval = 0.15;

/** One substrate owns its heat state and decides how incoming heat propagates. */
export type HeatDomain = {
  id: string;
  /** How often this receiver needs fresh source geometry; zero samples every physics step. */
  sampleIntervalSeconds?: number;
  canReceive?(): boolean;
  sources(): readonly FireSource[];
  expose(sources: readonly FireSource[], dt: number): void;
  /** A domain with its own internal propagation can ignore its own published sources. */
  receivesOwnSources: boolean;
  captureState?(): unknown;
  restoreState?(state: unknown): void;
  reset?(): void;
};

export type ConductivePath = {
  points: Vec2[];
  contains(point: Vec2, radius?: number): boolean;
  intersects(
    rect: { x: number; y: number; width: number; height: number },
    padding?: number,
  ): boolean;
  pathTo(point: Vec2, radius?: number): Vec2[];
};

/** A substrate supplies its own connectivity and any heat response to a discharge. */
export type ConductiveDomain = {
  id: string;
  conduct(sources: readonly Vec2[], radiusPx: number): ConductivePath | null;
  ignite?(points: readonly Vec2[], radiusPx: number): void;
  captureState?(): unknown;
  restoreState?(state: unknown): void;
  reset?(): void;
};

class LiquidHeatDomain implements HeatDomain {
  readonly id = 'liquid';
  readonly sampleIntervalSeconds = liquidHeatInterval;
  readonly receivesOwnSources = false;
  private elapsed = 0;

  constructor(private readonly renderer: Renderer) {}

  sources() {
    return this.renderer.burningLiquidSources?.() ?? [];
  }

  expose(sources: readonly FireSource[], dt: number) {
    if (!sources.length) {
      this.elapsed = 0;
      return;
    }
    this.elapsed += dt;
    if (this.elapsed < liquidHeatInterval) return;
    this.renderer.igniteLiquidsFromFire?.(sources);
    this.elapsed %= liquidHeatInterval;
  }

  captureState() {
    return this.elapsed;
  }

  restoreState(elapsed: unknown) {
    if (typeof elapsed !== 'number' || !Number.isFinite(elapsed) || elapsed < 0)
      throw new Error('Invalid liquid heat checkpoint');
    this.elapsed = elapsed;
  }

  reset() {
    this.elapsed = 0;
  }
}

/** World-owned contact phase: snapshot source domains, then expose each receiver. */
export class MaterialInteractions {
  private readonly domains: HeatDomain[];
  private readonly conductiveDomains: ConductiveDomain[];
  private readonly heatClocks = new Map<string, number>();

  constructor(scene: SceneGeometry, renderer: Renderer) {
    this.domains = [
      {
        id: 'scene',
        sampleIntervalSeconds: 1 / 15,
        canReceive: () => scene.hasFireTargets?.() ?? true,
        receivesOwnSources: true,
        sources: () => scene.burningFireSources?.() ?? [],
        expose: (sources, dt) => scene.exposeToFire?.(sources, dt),
      },
      new LiquidHeatDomain(renderer),
    ];
    this.conductiveDomains = [
      {
        id: 'liquid',
        conduct: (sources, radius) =>
          renderer.hasConductiveLiquidNear?.(sources, radius) === false
            ? null
            : (renderer.conductLightning?.(sources, radius) ?? null),
        ignite: (points, radius) => renderer.igniteConductedLiquids?.(points, radius),
      },
    ];
  }

  registerHeatDomain(domain: HeatDomain) {
    if (this.domains.some((registered) => registered.id === domain.id))
      throw new Error(`Heat domain already registered: ${domain.id}`);
    if (!!domain.captureState !== !!domain.restoreState)
      throw new Error(`Heat domain checkpoint methods must be paired: ${domain.id}`);
    this.domains.push(domain);
    this.heatClocks.set(domain.id, 0);
    return () => {
      const index = this.domains.indexOf(domain);
      if (index >= 0) this.domains.splice(index, 1);
      this.heatClocks.delete(domain.id);
    };
  }

  registerConductiveDomain(domain: ConductiveDomain) {
    if (this.conductiveDomains.some((registered) => registered.id === domain.id))
      throw new Error(`Conductive domain already registered: ${domain.id}`);
    if (!!domain.captureState !== !!domain.restoreState)
      throw new Error(`Conductive domain checkpoint methods must be paired: ${domain.id}`);
    this.conductiveDomains.push(domain);
    return () => {
      const index = this.conductiveDomains.indexOf(domain);
      if (index >= 0) this.conductiveDomains.splice(index, 1);
    };
  }

  captureState() {
    const capture = (domains: readonly (HeatDomain | ConductiveDomain)[]) =>
      domains.map((domain) => ({ id: domain.id, state: cloneState(domain.captureState?.()) }));
    return {
      heat: capture(this.domains),
      heatClocks: this.domains.map((domain) => ({
        id: domain.id,
        elapsed: this.heatClocks.get(domain.id) ?? 0,
      })),
      conductive: capture(this.conductiveDomains),
    };
  }

  validateState(state: ReturnType<MaterialInteractions['captureState']>) {
    const matches = (
      saved: readonly { id: string }[],
      domains: readonly (HeatDomain | ConductiveDomain)[],
    ) =>
      saved.length === domains.length &&
      saved.every((entry, index) => entry.id === domains[index].id);
    if (
      !matches(state.heat, this.domains) ||
      !matches(state.heatClocks, this.domains) ||
      !matches(state.conductive, this.conductiveDomains)
    )
      throw new Error('Material domain registry changed since the checkpoint');
  }

  restoreState(state: ReturnType<MaterialInteractions['captureState']>) {
    this.validateState(state);
    this.domains.forEach((domain, index) =>
      domain.restoreState?.(cloneState(state.heat[index].state)),
    );
    this.heatClocks.clear();
    for (const { id, elapsed } of state.heatClocks) this.heatClocks.set(id, elapsed);
    this.conductiveDomains.forEach((domain, index) =>
      domain.restoreState?.(cloneState(state.conductive[index].state)),
    );
  }

  reset() {
    this.heatClocks.clear();
    for (const domain of this.domains) domain.reset?.();
    for (const domain of this.conductiveDomains) domain.reset?.();
  }

  /** A discharge follows connected conductive liquid, using the same wet-cell topology as fire. */
  conduct(sources: readonly Vec2[], radiusPx: number) {
    type PathEntry = {
      path: ConductivePath;
      bridges: { point: Vec2; owner: PathEntry | null }[];
    };
    const paths: PathEntry[] = [];
    const seen = new Set(sources.map((point) => `${point.x}:${point.y}`));
    const visitedDomains = new Set<string>();
    let frontier: { point: Vec2; origin: string | null; owner: PathEntry | null }[] = sources.map(
      (point) => ({ point, origin: null, owner: null }),
    );
    for (let round = 0; round < 8 && frontier.length; round++) {
      const next: typeof frontier = [];
      for (const domain of this.conductiveDomains) {
        const inputs = frontier.filter((entry) => entry.origin !== domain.id);
        if (!inputs.length) continue;
        const path = domain.conduct(
          inputs.map((entry) => entry.point),
          radiusPx,
        );
        if (!path?.points.length) continue;
        const connected = inputs.filter((input) => path.contains(input.point, radiusPx));
        const entry: PathEntry = {
          path,
          bridges: (connected.length ? connected : inputs).map(({ point, owner }) => ({
            point,
            owner,
          })),
        };
        let discovered = false;
        for (const point of path.points) {
          const key = `${point.x}:${point.y}`;
          if (seen.has(key)) continue;
          seen.add(key);
          next.push({ point, origin: domain.id, owner: entry });
          discovered = true;
        }
        if (discovered || !visitedDomains.has(domain.id)) paths.push(entry);
        visitedDomains.add(domain.id);
      }
      frontier = next;
    }
    return {
      points: paths.flatMap(({ path }) => path.points),
      contains: (point: Vec2, radius = 0) => paths.some(({ path }) => path.contains(point, radius)),
      intersects: (rect: { x: number; y: number; width: number; height: number }, padding = 0) =>
        paths.some(({ path }) => path.intersects(rect, padding)),
      pathTo: (point: Vec2, radius = 0) => {
        const candidates = paths
          .map((entry) => ({ entry, local: entry.path.pathTo(point, radius) }))
          .filter(({ local }) => local.length);
        const selected = candidates.sort((a, b) => {
          const endA = a.local[a.local.length - 1],
            endB = b.local[b.local.length - 1];
          return (
            Math.hypot(endA.x - point.x, endA.y - point.y) -
            Math.hypot(endB.x - point.x, endB.y - point.y)
          );
        })[0];
        if (!selected) return [];
        let route = [...selected.local];
        let entry = selected.entry;
        while (true) {
          const bridge = entry.bridges
            .filter((input) => input.owner)
            .sort(
              (a, b) =>
                Math.hypot(a.point.x - route[0].x, a.point.y - route[0].y) -
                Math.hypot(b.point.x - route[0].x, b.point.y - route[0].y),
            )[0];
          if (!bridge?.owner) break;
          const upstream = bridge.owner.path.pathTo(bridge.point, radius);
          if (
            !route.length ||
            Math.hypot(route[0].x - bridge.point.x, route[0].y - bridge.point.y) > 1e-6
          )
            route.unshift(bridge.point);
          route = [...upstream, ...route];
          entry = bridge.owner;
        }
        const start = sources.reduce<Vec2 | null>(
          (nearest, source) =>
            !nearest ||
            Math.hypot(source.x - route[0].x, source.y - route[0].y) <
              Math.hypot(nearest.x - route[0].x, nearest.y - route[0].y)
              ? source
              : nearest,
          null,
        );
        if (start && Math.hypot(start.x - route[0].x, start.y - route[0].y) > 1e-6)
          route.unshift(start);
        return route.filter(
          (point, index) =>
            index === 0 ||
            Math.hypot(point.x - route[index - 1].x, point.y - route[index - 1].y) > 1e-6,
        );
      },
    };
  }

  igniteConducted(points: readonly Vec2[], radiusPx: number) {
    for (const domain of this.conductiveDomains) domain.ignite?.(points, radiusPx);
  }

  stepFire(dt: number) {
    const domains = [...this.domains];
    const due = domains.map((domain) => {
      const elapsed = (this.heatClocks.get(domain.id) ?? 0) + dt;
      const interval = domain.sampleIntervalSeconds ?? 0;
      if (interval > 0 && elapsed + 1e-9 < interval) {
        this.heatClocks.set(domain.id, elapsed);
        return 0;
      }
      this.heatClocks.set(domain.id, interval > 0 ? elapsed % interval : 0);
      return elapsed;
    });
    const receivers = due.map(
      (elapsed, index) => elapsed > 0 && domains[index].canReceive?.() !== false,
    );
    if (!receivers.some(Boolean)) return;
    const snapshots = domains.map((domain, source) =>
      receivers.some(
        (receives, receiver) =>
          receives && (receiver !== source || domains[receiver].receivesOwnSources),
      )
        ? domain.sources().map(snapshotFireSource)
        : [],
    );
    domains.forEach((domain, receiver) => {
      if (!receivers[receiver]) return;
      const sources = snapshots.flatMap((batch, source) =>
        receiver === source && !domain.receivesOwnSources ? [] : batch,
      );
      domain.expose(sources, due[receiver]);
    });
  }
}
