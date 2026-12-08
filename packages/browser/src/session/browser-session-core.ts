import { Engagement } from './engagement';
import browserStyles from '../browser.css?inline';
import { SessionController, type SessionScene } from './session-controller';
import { createBrowserPointer } from '../browser-pointer';
import { normalizeSessionOptions, resolveSessionUpdate } from './session-options';
import { applySessionRenderOptions } from './session-render-options';
import type { Renderer } from '@joy-ride/engine/rendering';
import { GameWorld, PresentedFrameRate } from '@joy-ride/engine/engine';

import { EngineAudio } from '@joy-ride/engine/audio';

import { magnitude, Simulation, v, type Controls } from '@joy-ride/engine/simulation';
import { Odometer, vehicleReadout } from '@joy-ride/engine/vehicles';

import { DomCollisions } from '@joy-ride/engine/physics';
import { PlaygroundRegistry } from '@joy-ride/engine/playground';

import { PagePlayground } from '../page/page-playground';
import { BrowserRuntime, BrowserResources, invokeHost } from '../browser-runtime';
import type {
  BrowserSessionOptions,
  BrowserSessionUpdate,
  BrowserPresentation,
} from '../contracts';

export type SessionRendering = Pick<
  typeof import('@joy-ride/engine/rendering'),
  'Renderer' | 'installPageLayers'
>;

export class BrowserSessionCore {
  private options: ReturnType<typeof normalizeSessionOptions>;
  private authoredOptions: BrowserSessionOptions;
  private readonly resources = new BrowserResources();
  private releaseLayers?: () => void;
  private disposed = false;
  private focused = false;
  private readonly engagement = new Engagement((event, detail) => {
    const root = this.playground?.registry.root ?? this.canvas;
    root.dispatchEvent(new CustomEvent(`joyride:${event}`, { bubbles: true, detail }));
  });
  private ownsFocus = (target: EventTarget | null): boolean => {
    const scope = this.canvas.dataset.jrFocusScope;
    for (let node = target; node instanceof Element;) {
      if (node === this.canvas || (scope && node.getAttribute('data-jr-focus-scope') === scope))
        return true;
      const root = node.getRootNode();
      node = node.parentElement ?? ('host' in root ? (root as ShadowRoot).host : null);
    }
    return false;
  };
  private activeFocus = () => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return this.ownsFocus(active);
  };
  private focusCanvas = () => {
    if (!this.disposed) this.canvas.focus({ preventScroll: true });
  };
  private setFocused = (focused: boolean) => {
    if (this.focused === focused) return;
    this.focused = focused;
    if (!focused && this.options.requireFocus) {
      this.engagement.blur();
      this.renderer?.interruptFollow();
      this.controller.releaseInput();
      this.controller.pauseInput();
    }
    this.host(this.options.onFocusChange, focused);
  };
  private odometer: Odometer | null = null;
  private simulation: Simulation | null = null;
  private renderer: Renderer | null = null;
  private world: GameWorld | null = null;
  private playground: PagePlayground | null = null;
  private boundSpecs: BrowserSessionOptions['bindings'] = undefined;
  private bindings: ReturnType<PlaygroundRegistry['bindAll']> = [];
  private collisions: DomCollisions | null = null;
  private sound: EngineAudio | null = null;
  private readonly controller: SessionController;
  private scene: SessionScene | null = null;
  private resetFrameClock: () => void = () => {};
  constructor(
    readonly canvas: HTMLCanvasElement,
    options: BrowserSessionOptions = {},
    private readonly presentation: BrowserPresentation,
    private readonly rendering: SessionRendering,
  ) {
    this.authoredOptions = { ...options };
    this.options = normalizeSessionOptions(this.authoredOptions);
    this.controller = new SessionController({
      scene: () => this.scene,
      options: () => this.options,
      audio: () => this.sound,
      hasInputFocus: () => !this.options.requireFocus || this.focused,
      acceptsKeyboard: (event) =>
        !this.options.requireFocus || (this.focused && event.composedPath().some(this.ownsFocus)),
      focus: () => this.focusCanvas(),
      activity: this.engagement.activity,
      exit: () => this.engagement.stop('exit'),
      resetClock: () => this.resetFrameClock(),
      report: (error) => this.report(error),
    });
    try {
      this.resources.own(() => this.releaseLayers?.());
      if (this.options.overlay) {
        const style = document.createElement('style');
        style.dataset.jrBrowserStyles = '';
        style.textContent = browserStyles;
        this.resources.own(() => style.remove());
        document.head.append(style);
        const layers = this.rendering.installPageLayers(this.options.foregroundSelector);
        this.releaseLayers = () => layers.dispose();
      }
      const cleanup = this.mount();
      if (cleanup) this.resources.own(cleanup);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  private report = (error: unknown) => {
    const registry = this.playground?.registry ?? this.options.playground;
    if (registry) registry.report(error);
    else console.error('JoyRide host callback failed', error);
  };
  private host = <Args extends unknown[], Result>(
    callback: ((...args: Args) => Result) | undefined,
    ...args: Args
  ) => invokeHost(this.report, callback, ...args);
  get handle() {
    return this.controller.handle;
  }
  touchChange = (controls: Controls) => {
    if (this.disposed) return;
    if (
      this.options.requireFocus &&
      (controls.throttle || controls.steer || controls.action || controls.boost || controls.rocket)
    )
      this.focusCanvas();
    this.controller.touchChange(controls);
  };
  update(patch: BrowserSessionUpdate) {
    if (this.disposed) throw new Error('Browser session is disposed');
    const previous = this.options;
    const { authored, options } = resolveSessionUpdate(this.authoredOptions, previous, patch);
    this.authoredOptions = authored;
    this.options = options;
    if (!previous.requireFocus && this.options.requireFocus && !this.focused) {
      this.engagement.blur();
      this.renderer?.interruptFollow();
      this.controller.releaseInput();
      this.controller.pauseInput();
    }
    if (previous.vehicleDestructible !== this.options.vehicleDestructible) {
      this.world?.setVehicleDestructible(this.options.vehicleDestructible);
    }
    if (previous.toolsEnabled !== this.options.toolsEnabled)
      this.world?.setToolsEnabled(this.options.toolsEnabled);
    if (previous.mode !== this.options.mode) {
      const sim = this.simulation;
      if (sim && this.options.mode && sim.mode !== this.options.mode) {
        this.world?.focusVehicle?.setMode(this.options.mode);
        this.renderer?.reset();
      }
    }
    if (previous.preset !== this.options.preset) {
      const world = this.world;
      if (world?.playerVehicle)
        world.configureVehicle(world.playerVehicle.id, { preset: this.options.preset });
    }
    if (previous.paused !== this.options.paused) {
      if (this.simulation) this.simulation.paused = this.options.paused;
      if (this.options.paused) {
        this.controller.pauseInput();
      }
    }
    if (
      previous.paused !== this.options.paused ||
      previous.audioEnabled !== this.options.audioEnabled
    ) {
      const sim = this.simulation;
      if (this.options.paused && !this.options.audioEnabled && sim) this.renderer?.restorePage(sim);
    }
    if (
      previous.overlay !== this.options.overlay ||
      previous.viewportWalls !== this.options.viewportWalls
    ) {
      const game = this.world;
      const player = game?.playerVehicle;
      if (player) player.sim.barrier = this.options.overlay && this.options.viewportWalls;
    }
    if (previous.idleSound !== this.options.idleSound) {
      this.sound?.setIdleSound(this.options.idleSound);
    }
    if (previous.masterVolume !== this.options.masterVolume) {
      this.sound?.setMasterVolume(this.options.masterVolume);
    }
    if (previous.showHealthBars !== this.options.showHealthBars)
      this.collisions?.setShowHealthBars(this.options.showHealthBars);
    if (previous.destructibleBurnSeconds !== this.options.destructibleBurnSeconds) {
      this.collisions?.setDestructibleBurnSeconds(this.options.destructibleBurnSeconds);
    }
    if (previous.deform !== this.options.deform) {
      this.world?.setDeformationEnabled(this.options.deform);
    }
    if (this.renderer) applySessionRenderOptions(this.renderer, this.options, previous);
    if (previous.audioEnabled !== this.options.audioEnabled) this.updateAudio();
    if (
      previous.autoPaint !== this.options.autoPaint ||
      previous.overlay !== this.options.overlay
    ) {
      this.collisions?.setAutoPaint(this.options.overlay && this.options.autoPaint);
    }
    if (
      previous.overlay !== this.options.overlay ||
      previous.foregroundSelector !== this.options.foregroundSelector
    ) {
      this.releaseLayers?.();
      this.releaseLayers = (() => {
        if (!this.options.overlay) return;
        const layers = this.rendering.installPageLayers(this.options.foregroundSelector);
        return () => layers.dispose();
      })();
    }
    if (previous.bindings !== this.options.bindings) this.replaceBindings();
  }
  private updateAudio() {
    const sound = this.sound;
    if (!sound) return;
    if (this.options.audioEnabled) void sound.start();
    else if (this.options.audioEngine) sound.setActive(false);
    else {
      sound.stop();
      this.sound = new EngineAudio(this.simulation?.car.preset ?? this.options.preset, {
        idleSound: this.options.idleSound,
        masterVolume: this.options.masterVolume,
      });
    }
  }
  private replaceBindings() {
    const registry = this.playground?.registry;
    if (!registry || this.boundSpecs === this.options.bindings) return;
    const previous = this.boundSpecs;
    for (const binding of this.bindings) binding.dispose();
    try {
      this.bindings = registry.bindAll(this.options.bindings ?? []);
      this.boundSpecs = this.options.bindings;
    } catch (error) {
      this.bindings = registry.bindAll(previous ?? []);
      registry.report(error);
    }
  }
  private mount() {
    const canvas = this.canvas;
    if (!canvas) return;
    const resources = new BrowserResources();
    const disposeResources = () => resources.dispose();
    try {
      const sim = new Simulation();
      sim.setMode(this.options.mode ?? this.options.initialMode);
      sim.setPreset(this.options.preset);
      sim.paused = this.options.paused || this.options.initialArrivalPending;
      sim.body.angle = this.options.initialAngle;
      sim.barrier = this.options.overlay && this.options.viewportWalls;
      const renderer = new this.rendering.Renderer(
        canvas,
        this.options.overlay,
        this.options.quality,
      );
      if (this.options.initialArrivalPending) renderer.setVehicleArrivalOpacity(0);
      const disposeRenderer = () => renderer.dispose();
      resources.own(disposeRenderer);
      if (this.options.initialGroundMarks?.length)
        renderer.seedGroundMarks(this.options.initialGroundMarks);
      if (this.options.initialPuddles?.length)
        renderer.setInitialPuddles(
          this.options.initialPuddles.flatMap((puddle) => {
            const rect = puddle.target.current?.getBoundingClientRect();
            return rect
              ? [
                  {
                    kind: puddle.kind,
                    color: puddle.color,
                    point: v(
                      rect.left + rect.width / 2 + window.scrollX,
                      rect.top + rect.height / 2 + window.scrollY,
                    ),
                    amount: puddle.amount,
                  },
                ]
              : [];
          }),
        );
      const odometer = new Odometer();
      resources.own(() => odometer.flush());
      this.odometer = odometer;
      const saveOdometer = () => odometer.flush();

      let lastOdometerSave = 0;
      if (this.options.overlay && this.options.spawnTarget?.current) {
        const rect = this.options.spawnTarget.current.getBoundingClientRect();
        sim.body.position = renderer.world(
          v(rect.left + rect.width / 2, rect.top + rect.height / 2),
        );
      }
      const sound =
        this.options.audioEngine ??
        new EngineAudio(this.options.preset, {
          idleSound: this.options.idleSound,
          masterVolume: this.options.masterVolume,
        });
      if (!this.options.audioEngine) resources.own(() => (this.sound ?? sound).stop());
      const collisions = new DomCollisions({
        sceneOffset: () => renderer.virtualOffset(),
        projection: renderer.documentProjection,
      });
      const disposeCollisions = () => collisions.destroy();
      resources.own(disposeCollisions);
      const registry = this.options.overlay
        ? (this.options.playground ?? new PlaygroundRegistry(document, this.options.definitions))
        : null;
      if (registry) {
        if (!this.options.playground) resources.own(() => registry.dispose());
        collisions.setPlayground(registry);
        this.bindings = registry.bindAll(this.options.bindings ?? []);
        this.boundSpecs = this.options.bindings;
        resources.own(() => {
          for (const binding of this.bindings) binding.dispose();
          this.bindings = [];
        });
      }
      const game = new GameWorld(
        sim,
        renderer,
        odometer,
        () => this.sound ?? sound,
        this.options.overlay,
        collisions,
        {
          vehicleDestructible: this.options.vehicleDestructible,
          toolsEnabled: this.options.toolsEnabled,
          autoPaint: this.options.overlay && this.options.autoPaint,
        },
      );
      resources.disown(disposeRenderer);
      resources.disown(disposeCollisions);
      const runtime = new BrowserRuntime(game, registry);
      resources.own(() => runtime.dispose());
      this.world = game;
      const pageScene = runtime.page;
      this.playground = pageScene;
      this.scene = { world: game, playground: pageScene, simulation: sim, collisions, odometer };
      resources.own(() => this.controller.dispose());
      game.setDeformationEnabled(this.options.deform);
      applySessionRenderOptions(renderer, this.options);
      collisions.prepare(this.options.preset);
      collisions.setShowHealthBars(this.options.showHealthBars);
      collisions.setDestructibleBurnSeconds(this.options.destructibleBurnSeconds);
      sound.setIdleSound(this.options.idleSound);
      sound.setMasterVolume(this.options.masterVolume);
      this.simulation = sim;
      this.renderer = renderer;
      this.collisions = collisions;
      this.sound = sound;
      const pointer = createBrowserPointer(
        { canvas, sim, renderer, collisions, game },
        {
          options: () => ({
            ...this.options,
            onCarClick:
              this.options.onCarClick ??
              (this.options.requireFocus ? this.controller.handle.focus : undefined),
          }),
          toolbar: () => this.host(this.presentation.toolbar),
          paintedCar: this.controller.paintedCar,
          activity: this.engagement.activity,
          hasFocus: () => this.focused,
          beginPlacement: () => {
            if (this.options.requireFocus) this.focusCanvas();
            this.controller.beginPlacement();
          },
          carClicked: (anchor) => {
            if (this.options.requireFocus && !this.focused) {
              this.focusCanvas();
              return;
            }
            this.host(this.options.onCarClick, anchor);
          },
        },
      );
      resources.own(() => pointer.dispose());
      let lastReport = 0;
      const frameRate = new PresentedFrameRate();
      const gameLoop = runtime.clock(
        () => !sim.paused && !document.hidden,
        (step) => stepFrame(step),
        (time, elapsed) => presentFrame(time, elapsed),
      );
      const resetTiming = () => {
        gameLoop.reset();
        frameRate.reset();
        this.controller.releaseInput();
      };
      this.resetFrameClock = resetTiming;
      const blur = () => {
        this.engagement.blur();
        this.setFocused(false);
        pointer.clear();
        resetTiming();
      };
      const visibility = () => {
        if (document.hidden) {
          blur();
          this.sound?.setActive(false);
        }
      };
      const resize = new ResizeObserver(() => {
        renderer.resize();
        if (
          this.options.overlay &&
          this.options.spawnTarget?.current &&
          sim.paused &&
          !this.options.audioEnabled &&
          !this.controller.hasArrival
        ) {
          const rect = this.options.spawnTarget.current.getBoundingClientRect();
          sim.body.position = renderer.world(
            v(rect.left + rect.width / 2, rect.top + rect.height / 2),
          );
        }
      });
      resources.own(() => resize.disconnect());
      resize.observe(canvas);
      if (this.options.overlay) resize.observe(document.body);
      if (this.options.overlay && this.options.spawnTarget?.current)
        resize.observe(this.options.spawnTarget.current);
      const stepFrame = (step: number) => {
        pageScene?.sync();
        game.step(this.controller.selectInput(step, pointer.moved), step);
        pageScene?.step(step, !sim.paused && !document.hidden);
        this.controller.afterStep(pointer.moved);
      };
      const presentFrame = (time: number, elapsed: number) => {
        pageScene?.sync();
        if (sim.paused || document.hidden) pageScene?.step(0, false);
        const fps = frameRate.sample(time);
        const focusVehicle = game.focusVehicle;
        if (!focusVehicle) return;
        const readout = vehicleReadout(focusVehicle, this.sound, game.points, game.totalPoints);
        pageScene?.present({
          fps,
          speedMps: magnitude(focusVehicle.sim.body.velocity),
          rpm: readout.rpm ?? 0,
          gear: readout.gear ?? 'N',
          health: focusVehicle.sim.car.health,
          points: game.points,
        });
        const controls = this.controller.presentationInput();
        const arrow = pointer.dragArrow();
        game.present(
          time,
          elapsed,
          controls,
          this.controller.hornHeld,
          this.options.audioEnabled,
          this.options.masterVolume,
          arrow,
        );
        pointer.present();
        if (!document.hidden) {
          renderer.setCameraFrame(this.host(this.presentation.cameraFrame) ?? null);
        }
        if (time - lastOdometerSave >= 2000) {
          odometer.flush();
          lastOdometerSave = time;
        }
        if (this.options.onStateChange && time - lastReport > 100) {
          this.host(this.options.onStateChange, game.snapshot());
          lastReport = time;
        }
      };
      if (
        this.options.toolsEnabled ||
        (this.options.overlay && document.querySelector('[data-jr-burnable],[data-jr-combustible]'))
      )
        renderer.prepareFire();
      gameLoop.start();
      pointer.listen(resources);
      resources.listen(window, 'keydown', this.controller.keyDown);
      resources.listen(window, 'keyup', this.controller.keyUp);
      resources.listen(canvas, 'focus', () => this.setFocused(true));
      resources.listen(canvas, 'blur', (event: FocusEvent) =>
        this.setFocused(this.ownsFocus(event.relatedTarget)),
      );
      resources.listen(
        document,
        'focusin',
        (event: FocusEvent) => {
          this.setFocused(event.composedPath().some(this.ownsFocus));
        },
        true,
      );
      resources.listen(
        document,
        'focusout',
        (event: FocusEvent) => {
          if (this.ownsFocus(event.relatedTarget)) return;
          queueMicrotask(() => {
            if (!this.disposed) this.setFocused(this.activeFocus());
          });
        },
        true,
      );
      resources.listen(
        window,
        'pointerdown',
        (event: PointerEvent) => {
          if (event.composedPath().some(this.ownsFocus)) this.setFocused(true);
          else if (!pointer.hitsVehicle(event)) this.setFocused(false);
        },
        true,
      );
      resources.listen(window, 'focus', () => this.setFocused(this.activeFocus()));
      resources.listen(window, 'blur', blur);
      resources.listen(window, 'pagehide', saveOdometer);
      resources.listen(document, 'visibilitychange', visibility);
      if (this.options.autoFocus) this.focusCanvas();
      if (registry)
        queueMicrotask(() => {
          if (!this.disposed) this.host(this.options.onReady, game, registry);
        });
      return () => {
        disposeResources();
        this.playground = null;
        if (this.world === game) this.world = null;
        this.sound?.setHorn(false);
        odometer.flush();
        if (this.odometer === odometer) this.odometer = null;
        this.scene = null;
        this.resetFrameClock = () => {};
        this.simulation = null;
        this.renderer = null;
        this.collisions = null;
        this.sound = null;
      };
    } catch (error) {
      disposeResources();
      this.world = null;
      this.playground = null;
      this.scene = null;
      this.simulation = null;
      this.renderer = null;
      this.collisions = null;
      this.sound = null;
      throw error;
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.engagement.dispose();
    this.resources.dispose();
  }
}
