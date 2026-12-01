import type { SlowMoOptions } from '../slow-mo';
import type {
  VehicleLightingOptions,
  VehicleLightToggle,
} from '../../rendering/vehicle/vehicle-lighting-config';
import { GameWorld, type GameState } from '../game-world';
import { GameLoop } from '../game-loop';
import { PresentedFrameRate } from '../presented-frame-rate';
import { invokeHost } from '../host-callbacks';
import { CanvasScene } from './canvas-scene';
import { validateLevel, type CanvasLevel, type LevelObject } from './canvas-level';
import { worldToScene } from '../scene-geometry';
import { Renderer } from '../../rendering/renderer';
import { EngineAudio } from '../../audio/engine-audio';
import { Simulation, type Controls } from '../../vehicle/simulation';
import { vehiclePresets, type VehiclePreset } from '../../vehicle/presets';
import { Odometer } from '../../vehicle/odometer';
import { readControls, movementKeys } from '../../input/keyboard';
import {
  liquidKind,
  liquidColor,
  type LiquidColor,
  type LiquidKind,
  type LiquidSource,
  type LiquidPourOptions,
} from '../../physics/liquid/liquid-config';
import { resolveCoreOptions } from '../../playground/runtime-options';
import { type CoreOptionsPatch } from '../../options/catalog';
import { applyRenderingSettings } from '../../options/render-options';

export type CanvasWorldFrame = { time: number; fps: number; state: GameState };
/** Screen-space insets in CSS pixels, independent of camera zoom and world coordinates. */
export type CanvasWorldSafeArea = { top: number; right: number; bottom: number; left: number };
export type CanvasWorldOptions = CoreOptionsPatch & {
  preset?: VehiclePreset;
  muted?: boolean;
  audioSet?: string;
  paused?: boolean;
  viewScale?: number;
  /** Reserve room for fixed host UI while continuing to render the entire canvas. */
  safeArea?: Partial<CanvasWorldSafeArea>;
  /** Rotate the world so the vehicle always points up. Defaults to north-up. */
  cameraLock?: boolean;
  /** Camera damping time in seconds; zero follows immediately. Default .25. */
  cameraSmoothing?: number;
  drawGround?: NonNullable<import('../scene-geometry').SceneGeometry['drawGround']>;
  drawForeground?: NonNullable<import('../scene-geometry').SceneGeometry['drawForeground']>;
  /** Optional host driving assist, applied once per physics step. Disabled inputs bypass it. */
  filterControls?: (controls: Readonly<Controls>, seconds: number) => Controls;
  onStep?: (seconds: number) => void;
  onPauseChange?: (paused: boolean) => void;
  /** Hosts without a pause UI can disable the P shortcut. Defaults true. */
  pauseShortcut?: boolean;
  /** One notification per fresh horn press, independent of audio being muted. */
  onHorn?: () => void;
  onPresent?: (context: CanvasRenderingContext2D, frame: CanvasWorldFrame) => void;
};
/** Browser host for a canvas-owned world. Inputs belong to this canvas, not the page.
 * Geometry and simulation are independent of DOM layout and document scrolling.
 */
export class CanvasWorld {
  readonly scene: CanvasScene;
  readonly renderer: Renderer;
  readonly world: GameWorld;
  readonly sound: EngineAudio;
  private loop: GameLoop;
  private held = new Set<string>();
  private slotPresses = new Set<number>();
  private external: Controls | null = null;
  private actions: Partial<Controls> = {};
  private settings: ReturnType<typeof resolveCoreOptions>;
  private muted: boolean;
  private paused: boolean;
  private inputEnabled = true;
  private disposed = false;
  private addedInitialLiquids: { source: LiquidSource; options: LiquidPourOptions }[] = [];
  private readonly frameRate = new PresentedFrameRate();
  private resetPoint: ReturnType<GameWorld['saveState']>;
  private resize: ResizeObserver;
  private oldTabIndex: number;
  private readonly reportHostError = (error: unknown) =>
    console.error('Joy Ride canvas host callback failed.', error);
  constructor(
    readonly canvas: HTMLCanvasElement,
    level: CanvasLevel,
    private options: CanvasWorldOptions = {},
  ) {
    const settings = resolveCoreOptions({
      ...options,
      surfaceTone: options.surfaceTone ?? 'dark',
    });
    this.settings = settings;
    this.muted = options.muted ?? true;
    this.paused = options.paused ?? false;
    this.oldTabIndex = canvas.tabIndex;
    canvas.tabIndex = 0;
    const preset = options.preset ?? vehiclePresets.porsche911997;
    const sim = new Simulation();
    sim.setMode('car');
    sim.setPreset(preset);
    sim.barrier = false;
    this.renderer = new Renderer(canvas, false, settings.quality, true);
    applyRenderingSettings(this.renderer, settings);
    this.renderer.deadZone = false;
    this.renderer.setCameraLock(options.cameraLock ?? false);
    this.setCameraSmoothing(options.cameraSmoothing ?? 0.25);
    this.scene = new CanvasScene(level);
    this.scene.showHealthBars = settings.showHealthBars;
    const painter = (callback: CanvasWorldOptions['drawGround']) =>
      callback &&
      ((...args: Parameters<NonNullable<typeof callback>>) => {
        args[0].save();
        try {
          invokeHost(this.reportHostError, callback, ...args);
        } finally {
          args[0].restore();
        }
      });
    this.scene.groundPainter = painter(options.drawGround);
    this.scene.foregroundPainter = painter(options.drawForeground);
    this.sound = new EngineAudio(preset, {
      masterVolume: this.muted ? 0 : settings.masterVolume,
      idleSound: settings.idleSound,
      audioSet: options.audioSet,
    });
    this.world = new GameWorld(
      sim,
      this.renderer,
      new Odometer(null),
      () => this.sound,
      false,
      this.scene,
      options,
    );
    this.loadLevel(level);
    this.resetPoint = this.world.saveState();
    this.loop = new GameLoop(
      () => !this.paused && !document.hidden && canvas.clientWidth > 0 && canvas.clientHeight > 0,
      (seconds) => {
        const raw = this.input();
        const controls =
          this.inputEnabled && this.options.filterControls
            ? (invokeHost(this.reportHostError, this.options.filterControls, raw, seconds) ?? {
                throttle: 0,
                steer: 0,
                action: false,
                boost: false,
              })
            : raw;
        this.world.step({ controls, userDriven: true }, seconds);
        invokeHost(this.reportHostError, this.options.onStep, seconds);
        this.slotPresses.clear();
      },
      (time, elapsed) => {
        const fps = this.frameRate.sample(time);
        const controls = this.input();
        this.world.present(
          time,
          elapsed,
          controls,
          this.held.has('KeyH'),
          true,
          this.muted ? 0 : this.settings.masterVolume,
        );
        const context = canvas.getContext('2d');
        if (context && this.options.onPresent) {
          context.save();
          try {
            invokeHost(this.reportHostError, this.options.onPresent, context, {
              time,
              fps: Math.round(fps),
              state: this.world.snapshot(),
            });
          } finally {
            context.restore();
          }
        }
      },
      1 / 120,
      // Bound catch-up work so one slow effects frame cannot trigger a replay spiral.
      4,
      this.reportHostError,
      (seconds) => this.world.advanceTime(seconds),
    );
    this.resize = new ResizeObserver(() => this.renderer.resize());
    this.resize.observe(canvas);
    canvas.addEventListener('keydown', this.keyDown);
    canvas.addEventListener('keyup', this.keyUp);
    canvas.addEventListener('pointerdown', this.focus);
    canvas.addEventListener('blur', this.release);
    window.addEventListener('blur', this.release);
    window.addEventListener('keyup', this.keyUp);
    document.addEventListener('visibilitychange', this.release);
    this.loop.start();
  }
  get slowMo() {
    return this.world.slowMo;
  }
  setSlowMo(active: boolean, options?: Partial<SlowMoOptions>) {
    if (options) this.slowMo.configure(options);
    this.slowMo.setActive(active);
  }
  private loadLevel(level: CanvasLevel) {
    this.scene.setDefinition(level);
    const spawn = this.scene.getDefinition().spawn;
    this.world.primaryVehicle.reset();
    this.world.sim.body.position = { ...spawn.position };
    this.world.sim.body.angle = spawn.angle ?? Math.PI / 2;
    this.world.resetEffects();
    this.renderer.setCanvasWorldScale(this.options.viewScale ?? 1);
    this.renderer.setInitialPuddles(
      (level.liquids ?? []).map((liquid) => ({ ...liquid, point: worldToScene(liquid.position) })),
    );
  }
  setLevel(level: CanvasLevel) {
    // Validate atomically before resetting vehicle/effects or replacing the checkpoint.
    const valid = validateLevel(level);
    this.release();
    this.addedInitialLiquids = [];
    this.loadLevel(valid);
    this.resetPoint.dispose();
    this.resetPoint = this.world.saveState();
    this.loop.reset();
  }
  getLevel() {
    const level = this.scene.getDefinition();
    return {
      ...level,
      liquids: [
        ...(level.liquids ?? []),
        ...this.addedInitialLiquids.map(({ source, options }) => ({
          kind: liquidKind(source),
          position: { ...options.at },
          amount: options.amount ?? 24,
          color: options.color ? liquidColor(options.color) : undefined,
        })),
      ],
    };
  }
  reset() {
    this.release();
    this.world.restoreState(this.resetPoint);
    this.setCameraLock(this.options.cameraLock ?? false);
    this.setCameraSmoothing(this.options.cameraSmoothing ?? 0.25);
    this.setViewScale(this.options.viewScale ?? 1);
    for (const { source, options } of this.addedInitialLiquids)
      this.renderer.addLiquid(source, options);
    this.world.sim.paused = this.paused;
    this.loop.reset();
    this.focus();
  }
  setPaused(paused: boolean) {
    this.paused = paused;
    this.world.sim.paused = paused;
    this.release();
    this.loop.reset();
    invokeHost(this.reportHostError, this.options.onPauseChange, paused);
  }
  updateSettings(patch: CoreOptionsPatch) {
    const previous = this.settings;
    const next = resolveCoreOptions({
      ...previous,
      ...patch,
      lighting: { ...previous.lighting, ...patch.lighting },
    });
    applyRenderingSettings(this.renderer, next, previous);
    if (next.vehicleDestructible !== previous.vehicleDestructible)
      this.world.setVehicleDestructible(next.vehicleDestructible);
    if (next.toolsEnabled !== previous.toolsEnabled) this.world.setToolsEnabled(next.toolsEnabled);
    if (next.showHealthBars !== previous.showHealthBars)
      this.scene.showHealthBars = next.showHealthBars;
    if (next.masterVolume !== previous.masterVolume)
      this.sound.setMasterVolume(this.muted ? 0 : next.masterVolume);
    if (next.idleSound !== previous.idleSound) this.sound.setIdleSound(next.idleSound);
    this.settings = next;
  }
  setLighting(options: Partial<VehicleLightingOptions>) {
    this.updateSettings({ lighting: options });
  }
  getLighting() {
    return this.renderer.getVehicleLighting();
  }
  toggleLight(light: VehicleLightToggle) {
    this.setLighting(this.renderer.toggleVehicleLight(light));
    return this.getLighting();
  }
  setMuted(muted: boolean) {
    this.muted = muted;
    this.sound.setMasterVolume(muted ? 0 : this.settings.masterVolume);
    if (!muted) void this.sound.start();
  }
  setViewScale(scale: number) {
    this.options.viewScale = scale;
    this.renderer.setCanvasWorldScale(scale);
  }
  setSafeArea(insets: Partial<CanvasWorldSafeArea>) {
    const inset = (value = 0) => (Number.isFinite(value) ? Math.max(0, value) : 0);
    this.options.safeArea = {
      top: inset(insets.top),
      right: inset(insets.right),
      bottom: inset(insets.bottom),
      left: inset(insets.left),
    };
  }
  /** Available screen rectangle for HUDs, camera anchors and host overlays; never clips scenery. */
  getSafeViewport() {
    const inset = (value = 0) => (Number.isFinite(value) ? Math.max(0, value) : 0);
    const area = this.options.safeArea ?? {};
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const x = Math.min(width, inset(area.left));
    const y = Math.min(height, inset(area.top));
    return {
      x,
      y,
      width: Math.max(0, width - x - inset(area.right)),
      height: Math.max(0, height - y - inset(area.bottom)),
    };
  }
  setCameraSmoothing(seconds: number) {
    const amount = Math.max(0, Math.min(2, Number.isFinite(seconds) ? seconds : 0.25));
    this.options.cameraSmoothing = amount;
    this.renderer.cameraSmoothing = amount;
  }
  setCameraLock(enabled: boolean) {
    this.options.cameraLock = enabled;
    this.renderer.setCameraLock(enabled);
  }
  /** For touch controls, scripted inputs, or a future editor's playtest transport. */
  private input(): Controls {
    if (!this.inputEnabled) return { throttle: 0, steer: 0, action: false, boost: false };
    return {
      ...(this.external ?? readControls(this.held)),
      ...this.actions,
      slotPresses: [...this.slotPresses],
    };
  }
  /** Keep rendering/step observers running during a scene transition without accepting driving input. */
  setInputEnabled(enabled: boolean) {
    if (enabled === this.inputEnabled) return;
    this.inputEnabled = enabled;
    this.release();
  }
  setAction(
    action:
      'machineGun' | 'flamethrower' | 'rocket' | 'eject' | 'ghost' | 'attractor' | 'lightning',
    pressed: boolean,
  ) {
    if (pressed) {
      this.actions[action] = true;
      void this.sound.start();
    } else delete this.actions[action];
  }
  setControls(controls: Controls | null) {
    this.external = controls;
    if (controls && (controls.throttle || controls.steer || controls.action || controls.boost))
      void this.sound.start();
  }
  addObject(object: LevelObject) {
    this.scene.upsertObject(object);
  }
  removeObject(id: string) {
    this.scene.removeObject(id);
  }
  /** Place a pool in world metres; mark initial pools to retain them on reset. */
  addLiquid(source: LiquidSource, options: LiquidPourOptions) {
    this.renderer.addLiquid(source, options);
    if (options.initial)
      this.addedInitialLiquids.push({
        source: liquidKind(source),
        options: {
          ...options,
          at: { ...options.at },
          color: options.color ? liquidColor(options.color) : undefined,
        },
      });
  }
  /** Actual live-pool contact at the vehicle's wheels, not residual tire coating. */
  isTouchingLiquid(source: LiquidSource) {
    const { sim, primaryVehicle } = this.world;
    return (
      !primaryVehicle.isGhost &&
      this.renderer.hasLiquidContact(
        source,
        sim.car.tires.map((tire) => sim.body.world(tire.local)),
      )
    );
  }
  pour(kind: LiquidKind = 'paint', color?: LiquidColor) {
    this.renderer.ejectLiquid(this.world.sim, kind, color);
    this.focus();
  }
  focus = () => {
    this.canvas.focus({ preventScroll: true });
    void this.sound.start();
  };
  private release = () => {
    this.held.clear();
    this.slotPresses.clear();
    this.external = null;
    this.actions = {};
    this.sound.setHorn(false);
    this.world.slowMo.stop();
  };
  private keyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const relevant =
      movementKeys.has(event.code) ||
      ['KeyH', 'KeyU', 'KeyP', 'KeyC', 'KeyV', 'Escape'].includes(event.code);
    if (!relevant) return;
    event.preventDefault();
    event.stopPropagation();
    this.external = null;
    if (!event.repeat && /^Digit[1-9]$/.test(event.code))
      this.slotPresses.add(Number(event.code.slice(-1)));
    if (event.code === 'KeyV' && !this.paused) this.world.slowMo.start();
    if (!event.repeat && event.code === 'KeyU') this.toggleLight('underglow');
    if (event.code === 'KeyH') {
      if (!event.repeat) invokeHost(this.reportHostError, this.options.onHorn);
      this.sound.setHorn(true);
    }
    if (!event.repeat && event.code === 'KeyP' && this.options.pauseShortcut !== false)
      this.setPaused(!this.paused);
    else if (!event.repeat && event.code === 'KeyC') this.world.fadeEffects();
    else if (event.code === 'Escape') {
      this.release();
      this.canvas.blur();
    } else this.held.add(event.code);
    void this.sound.start();
  };
  private keyUp = (event: KeyboardEvent) => {
    if (this.held.has(event.code)) event.stopPropagation();
    if (event.code === 'KeyV') this.world.slowMo.stop();
    if (event.code === 'KeyH') this.sound.setHorn(false);
    this.held.delete(event.code);
  };
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.release();
    this.resize.disconnect();
    this.canvas.removeEventListener('keydown', this.keyDown);
    this.canvas.removeEventListener('keyup', this.keyUp);
    this.canvas.removeEventListener('pointerdown', this.focus);
    this.canvas.removeEventListener('blur', this.release);
    window.removeEventListener('blur', this.release);
    window.removeEventListener('keyup', this.keyUp);
    document.removeEventListener('visibilitychange', this.release);
    this.canvas.tabIndex = this.oldTabIndex;
    this.world.dispose();
    this.sound.stop();
  }
}
