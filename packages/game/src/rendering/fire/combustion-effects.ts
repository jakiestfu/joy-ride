import {
  magnitude,
  minus,
  plus,
  times,
  v,
  type Simulation,
  type Vec2,
} from '../../vehicle/simulation';
import type { FluidBody, FluidQuality, FluidView, FluidWall } from '../fluid/fluid-config';
import type { FireMask } from './fire-mask';
import { FireMaskBatch } from './fire-mask-batch';
import { recordDriveTiming } from '../performance';
import type { RenderCamera } from '../scene/render-camera';
import type { Sparks } from '../weapons/sparks';
import { TireFire } from './tire-fire';
import { createFireFluid, type FlameStamp, type WebGLFluid } from '../webgl-fluid/solver';

/** Owns grounded fire, the shared WebGL combustion field, and their queued inputs. */
export class CombustionEffects {
  private readonly tireFire = new TireFire();
  private fluid: WebGLFluid | null = null;
  private fluidAttempted = false;
  private fluidClock = 0;
  private readonly maskBatch = new FireMaskBatch();
  private readonly sceneMasks = new Map<object, FireMask>();
  private hadSceneMasks = false;
  private stamps: FlameStamp[] = [];
  private blasts: { point: Vec2; radius: number }[] = [];
  private readonly vehicleAlpha = new WeakMap<Uint8Array, Uint8Array>();
  private readonly previousFireTire = new Map<number, Vec2>();
  private fireRefreshClock = 0;

  constructor(
    private readonly camera: RenderCamera,
    private quality: FluidQuality,
  ) {}

  get count() {
    return this.tireFire.count;
  }

  get managedBytes() {
    return this.tireFire.managedBytes + (this.fluid?.managedBytes ?? 0);
  }

  get resolution() {
    return this.fluid?.resolution;
  }

  get available() {
    return this.fluid?.available ?? false;
  }

  private prepare(): WebGLFluid | null {
    if (!this.fluidAttempted) {
      this.fluidAttempted = true;
      const started = performance.now();
      try {
        this.fluid = createFireFluid(this.camera.width, this.camera.height, this.quality);
      } catch (error) {
        console.error('Joy Ride fire requires WebGL2', error);
      } finally {
        recordDriveTiming('fire.prepare', started);
      }
    }
    return this.fluid?.available ? this.fluid : null;
  }

  ensure() {
    return !!this.prepare();
  }

  get running() {
    return !!this.fluid?.running;
  }

  setQuality(quality: FluidQuality) {
    this.quality = quality;
    this.fluid?.setQuality(quality);
  }

  resize(pixelRatio?: number) {
    this.fluid?.resize(this.camera.width, this.camera.height, false, pixelRatio);
  }

  alphaFor(mask: Uint8Array): Uint8Array {
    let alpha = this.vehicleAlpha.get(mask);
    if (!alpha) {
      alpha = mask.map((value) => (value ? 255 : 0));
      this.vehicleAlpha.set(mask, alpha);
    }
    return alpha;
  }

  /** Whether a scene mask queued now reaches the next solve instead of being replaced
   * by a later step's mask for the same key. With nothing queued, always true so the
   * solver clock keeps running. */
  sceneMasksDue(dt: number) {
    return !this.sceneMasks.size || this.fluidClock + dt >= this.solveInterval();
  }

  private solveInterval() {
    return 1 / (this.quality === 'high' ? 45 : this.quality === 'medium' ? 30 : 24);
  }

  queueMask(mask: FireMask) {
    if (this.prepare()) this.sceneMasks.set(mask.key, mask);
  }

  queueBlast(point: Vec2, radius: number) {
    this.blasts.push({ point, radius });
  }

  queueStamp(stamp: FlameStamp) {
    if (this.prepare()) this.stamps.push(stamp);
  }

  activateBuoyancy() {
    const fluid = this.prepare();
    if (!fluid) return false;
    fluid.activateBuoyancy();
    return true;
  }

  /** A vehicle jet enters the same fire field as grounded fire and burning objects. */
  emitJet(
    from: Vec2,
    to: Vec2,
    flow: Vec2,
    widthM: number,
    intensity: number,
    kind: 'rocket' | 'exhaust',
  ) {
    if (!this.prepare()) return;
    const start = this.camera.particlePoint(from);
    const end = this.camera.particlePoint(to);
    const delta = minus(end, start);
    const scale = this.camera.particleScale();
    const radius = Math.max(kind === 'rocket' ? 6 : 4, widthM * scale * 1.9);
    const count =
      kind === 'exhaust' && magnitude(delta) < 0.001
        ? 0
        : Math.min(10, Math.max(1, Math.ceil(magnitude(delta) / Math.max(4, radius))));
    const jetFlow = this.camera.pixelSpace
      ? v(flow.x * this.camera.zoom, -flow.y * this.camera.zoom)
      : { ...flow };
    for (let index = 0; index <= count; index++) {
      const age = 1 - index / Math.max(1, count);
      this.stamps.push({
        point: plus(
          plus(start, times(delta, index / Math.max(1, count))),
          kind === 'rocket' ? times(jetFlow, age * 0.025) : v(),
        ),
        radius: radius * (kind === 'rocket' ? 0.8 + age * 0.65 : 1),
        progress: kind === 'rocket' ? 0.08 + age * 0.48 : 0.95,
        flow: jetFlow,
        strength: kind === 'rocket' ? intensity * 5.2 : 4 + intensity * 8,
        source: kind === 'rocket' ? 'rocket' : undefined,
        stir: kind === 'rocket',
      });
    }
  }

  igniteTire(from: Vec2, to: Vec2, width: number, lifetime: number, spread: number) {
    this.tireFire.ignite(from, to, width, lifetime, spread);
  }

  stepTire(dt: number) {
    this.tireFire.step(dt);
  }

  emberSource() {
    return this.tireFire.emberSource();
  }

  clearTireHistory() {
    this.previousFireTire.clear();
    this.fireRefreshClock = 0;
  }

  stepBoostFire(sim: Simulation, dt: number, igniteLiquid: (point: Vec2) => void) {
    if (!sim.car.boostActive) {
      this.clearTireHistory();
      return;
    }
    this.fireRefreshClock += dt;
    const refresh = this.fireRefreshClock >= 1 / 15;
    if (refresh) this.fireRefreshClock %= 1 / 15;
    const scale = this.camera.particleScale();
    sim.car.tires.forEach((tire, index) => {
      if (tire.front) return;
      const point = this.camera.particlePoint(sim.body.world(tire.local));
      igniteLiquid(point);
      const previous = this.previousFireTire.get(index) ?? point;
      if (
        !refresh &&
        magnitude(minus(point, previous)) < 0.24 * scale &&
        this.previousFireTire.has(index)
      )
        return;
      this.igniteTire(
        previous,
        point,
        sim.car.preset.geometry.tireWidthM * scale,
        sim.car.preset.launch.fireLifetimeSeconds,
        0.24 * scale,
      );
      this.previousFireTire.set(index, point);
    });
  }

  private particleScreen(point: Vec2) {
    return this.camera.pixelSpace
      ? minus(point, this.camera.sceneScroll())
      : this.camera.screen(point);
  }

  step(
    dt: number,
    time: number,
    body: FluidBody | null,
    walls: readonly FluidWall[],
    fading: boolean,
    view: FluidView,
    sparks: Sparks,
  ) {
    const fluid = this.fluid ?? (this.tireFire.count ? this.prepare() : null);
    if (!fluid?.available) {
      this.stamps = [];
      this.blasts = [];
      this.sceneMasks.clear();
      return;
    }
    if (
      !this.stamps.length &&
      !this.blasts.length &&
      !this.sceneMasks.size &&
      !this.tireFire.count &&
      fluid.managedBytes === 0
    )
      return;
    this.fluidClock += dt;
    const interval = this.solveInterval();
    if (this.fluidClock < interval) return;
    const elapsed = Math.min(0.1, this.fluidClock);
    this.fluidClock = Math.max(0, this.fluidClock - interval);
    fluid.align(view);
    const groundStamps = fading ? [] : this.tireFire.stamps();
    if (groundStamps.length) fluid.activateBuoyancy();
    const stamps = [...this.stamps, ...groundStamps].map((stamp) => ({
      ...stamp,
      point: this.particleScreen(stamp.point),
      radius: stamp.radius * (this.camera.pixelSpace ? 1 : this.camera.zoom),
      flow: this.camera.pixelSpace
        ? stamp.flow
        : v(stamp.flow.x * this.camera.zoom, -stamp.flow.y * this.camera.zoom),
    }));
    this.stamps = [];
    for (const blast of this.blasts)
      fluid.queueRadialBlast(
        this.particleScreen(blast.point),
        blast.radius * (this.camera.pixelSpace ? 1 : this.camera.zoom),
      );
    this.blasts = [];
    const scroll = this.camera.pixelSpace ? this.camera.sceneScroll() : v();
    const masks = [...this.sceneMasks.values()].map((mask) => ({
      ...mask,
      x: mask.x - scroll.x,
      y: mask.y - scroll.y,
      origin: minus(mask.origin, scroll),
    }));
    this.sceneMasks.clear();
    const emberSamples = Math.min(8, masks.length);
    for (let index = 0; index < emberSamples; index++) {
      const mask = masks[Math.floor(((index + 0.5) * masks.length) / emberSamples)];
      if (!mask.smokeOnly) sparks.emitFire(mask, elapsed);
    }
    const batchStarted = performance.now();
    const fireMasks = this.maskBatch.combine(masks, this.camera.width, this.camera.height);
    recordDriveTiming('burn.batch', batchStarted);
    if (fireMasks.length || this.hadSceneMasks || fluid.hasSceneFire) {
      const burnStarted = performance.now();
      fluid.injectBurnMasks(fireMasks, elapsed, time);
      recordDriveTiming('burn.inject', burnStarted);
      this.hadSceneMasks = fireMasks.length > 0;
    }
    const started = performance.now();
    const rocketStamps = stamps.filter((stamp) => stamp.source === 'rocket');
    fluid.injectFlameStamps(
      rocketStamps.length ? stamps.filter((stamp) => stamp.source !== 'rocket') : stamps,
      elapsed,
      time,
    );
    if (rocketStamps.length) fluid.injectFlameStamps(rocketStamps, elapsed, time);
    recordDriveTiming('flame.inject', started);
    const fluidWalls = this.camera.pixelSpace
      ? walls.map((rect) => ({
          x: rect.x - scroll.x,
          y: rect.y - scroll.y,
          width: rect.width,
          height: rect.height,
        }))
      : [];
    const solveStarted = performance.now();
    fluid.step(
      elapsed,
      body && this.camera.pixelSpace
        ? {
            ...body,
            center: minus(body.center, v(this.camera.smokeMargin, this.camera.smokeMargin)),
          }
        : body,
      fluidWalls,
    );
    recordDriveTiming('flame.solve', solveStarted);
  }

  draw(
    context: CanvasRenderingContext2D,
    view: FluidView,
    dark: boolean,
    lights?: Parameters<WebGLFluid['drawTo']>[3],
  ) {
    this.fluid?.drawTo(context, view, dark, lights);
  }

  captureState() {
    const tireFire = this.tireFire.captureState();
    try {
      const flame = this.fluid?.captureState() ?? null;
      return {
        tireFire,
        flame,
        fluidAttempted: this.fluidAttempted,
        fluidClock: this.fluidClock,
        hadSceneMasks: this.hadSceneMasks,
        stamps: this.stamps.map((stamp) => ({
          ...stamp,
          point: { ...stamp.point },
          flow: { ...stamp.flow },
        })),
        blasts: this.blasts.map((blast) => ({ point: { ...blast.point }, radius: blast.radius })),
        previousFireTire: new Map(
          [...this.previousFireTire].map(([index, point]) => [index, { ...point }]),
        ),
        fireRefreshClock: this.fireRefreshClock,
        dispose: () => {
          tireFire.dispose();
          flame?.dispose();
        },
      };
    } catch (error) {
      tireFire.dispose();
      throw error;
    }
  }

  restoreState(state: ReturnType<CombustionEffects['captureState']>) {
    this.reset();
    this.tireFire.restoreState(state.tireFire);
    if (state.flame) {
      if (!this.fluid) this.fluidAttempted = false;
      const fluid = this.fluid ?? this.prepare();
      if (!fluid) throw new Error('Flame GPU context is unavailable');
      fluid.restoreState(state.flame);
      this.fluidAttempted = state.fluidAttempted;
    } else {
      this.fluid?.dispose();
      this.fluid = null;
      this.fluidAttempted = false;
    }
    this.fluidClock = state.fluidClock;
    this.hadSceneMasks = state.hadSceneMasks;
    this.stamps = state.stamps.map((stamp) => ({
      ...stamp,
      point: { ...stamp.point },
      flow: { ...stamp.flow },
    }));
    this.blasts = state.blasts.map((blast) => ({
      point: { ...blast.point },
      radius: blast.radius,
    }));
    for (const [index, point] of state.previousFireTire)
      this.previousFireTire.set(index, { ...point });
    this.fireRefreshClock = state.fireRefreshClock;
  }

  reset() {
    this.tireFire.reset();
    this.fluid?.reset();
    this.fluidClock = 0;
    this.sceneMasks.clear();
    this.hadSceneMasks = false;
    this.stamps = [];
    this.blasts = [];
    this.clearTireHistory();
  }

  dispose() {
    this.fluid?.dispose();
    this.tireFire.dispose();
  }
}
