import type { SceneGeometry } from './scene-geometry';
import type { Renderer } from '../rendering/renderer';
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

  captureState() {
    const capture = (domains: readonly HeatDomain[]) =>
      domains.map((domain) => ({ id: domain.id, state: cloneState(domain.captureState?.()) }));
    return {
      heat: capture(this.domains),
      heatClocks: this.domains.map((domain) => ({
        id: domain.id,
        elapsed: this.heatClocks.get(domain.id) ?? 0,
      })),
    };
  }

  validateState(state: ReturnType<MaterialInteractions['captureState']>) {
    const matches = (saved: readonly { id: string }[], domains: readonly HeatDomain[]) =>
      saved.length === domains.length &&
      saved.every((entry, index) => entry.id === domains[index].id);
    if (!matches(state.heat, this.domains) || !matches(state.heatClocks, this.domains))
      throw new Error('Material domain registry changed since the checkpoint');
  }

  restoreState(state: ReturnType<MaterialInteractions['captureState']>) {
    this.validateState(state);
    this.domains.forEach((domain, index) =>
      domain.restoreState?.(cloneState(state.heat[index].state)),
    );
    this.heatClocks.clear();
    for (const { id, elapsed } of state.heatClocks) this.heatClocks.set(id, elapsed);
  }

  reset() {
    this.heatClocks.clear();
    for (const domain of this.domains) domain.reset?.();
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
