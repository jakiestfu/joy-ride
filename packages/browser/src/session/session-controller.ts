import { normalizeSessionOptions } from './session-options';

import { normalizeVehicleLighting } from '@joy-ride/engine/rendering';
import { GameWorld, type StepInput } from '@joy-ride/engine/engine';

import { EngineAudio } from '@joy-ride/engine/audio';

import { plus, Simulation, v, type Controls, type Vec2 } from '@joy-ride/engine/simulation';
import { emptyDistanceReadout, Odometer } from '@joy-ride/engine/vehicles';

import { isEditableTarget, movementKeys, readControls, shortcutKeys } from '@joy-ride/engine/input';

import {
  DomCollisions,
  liquidColor,
  liquidKind,
  maskDocumentBounds,
} from '@joy-ride/engine/physics';

import { PagePlayground } from '../page/page-playground';
import { invokeHost } from '../browser-runtime';

import type {
  BrowserSessionHandle,
  CarAnchor,
  PlayerEntryOptions,
  PlayerEntryResult,
} from '../contracts';
import { planVehicleArrival, VehicleArrival } from '../vehicle/vehicle-arrival';

export type SessionScene = {
  readonly world: GameWorld;
  readonly playground: PagePlayground | null;
  readonly simulation: Simulation;
  readonly collisions: DomCollisions;
  readonly odometer: Odometer;
};
export type SessionControllerPort = {
  readonly scene: () => SessionScene | null;
  readonly options: () => ReturnType<typeof normalizeSessionOptions>;
  readonly audio: () => EngineAudio | null;
  readonly hasInputFocus: () => boolean;
  focus: () => void;
  activity?: () => void;
  exit?: () => void;
  acceptsKeyboard: (event: KeyboardEvent) => boolean;
  resetClock: () => void;
  report: (error: unknown) => void;
};
/** Owns driving input, target arrivals, and imperative session commands. */
export class SessionController {
  private readonly held = new Set<string>();
  private touch: Controls = { throttle: 0, steer: 0, action: false, boost: false };
  private arrival: VehicleArrival | null = null;
  private waitingForImage = false;
  private arrivalResolve: ((result: PlayerEntryResult) => void) | null = null;
  private pendingArrival: {
    timeout: ReturnType<typeof setTimeout>;
    resolve: (result: PlayerEntryResult) => void;
  } | null = null;
  private readonly pendingSlotPresses = new Set<number>();
  private readonly ghostPreview =
    process.env.NODE_ENV !== 'production' &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('ghostPreview');
  constructor(private readonly runtime: SessionControllerPort) {}
  private get options() {
    return this.runtime.options();
  }
  private get world() {
    return this.runtime.scene()?.world ?? null;
  }
  private get playground() {
    return this.runtime.scene()?.playground ?? null;
  }
  private get simulation() {
    return this.runtime.scene()?.simulation ?? null;
  }
  private get renderer() {
    return this.world?.renderer ?? null;
  }
  private get collisions() {
    return this.runtime.scene()?.collisions ?? null;
  }
  private get odometer() {
    return this.runtime.scene()?.odometer ?? null;
  }
  private get sound() {
    return this.runtime.audio();
  }
  private resetFrameClock = () => this.runtime.resetClock();
  private host = <Args extends unknown[], Result>(
    callback: ((...args: Args) => Result) | undefined,
    ...args: Args
  ) => invokeHost(this.runtime.report, callback, ...args);
  private stopArrival = (result: PlayerEntryResult = 'interrupted') => {
    if (this.waitingForImage) {
      this.waitingForImage = false;
      this.renderer?.setVehicleArrivalOpacity(1);
    }
    if (this.pendingArrival) {
      clearTimeout(this.pendingArrival.timeout);
      this.pendingArrival.resolve(result);
      this.pendingArrival = null;
    }
    if (this.arrival) {
      this.renderer?.setVehicleArrivalOpacity(1);
      this.arrivalResolve?.(result);
      this.arrivalResolve = null;
    }
    this.arrival = null;
  };
  private enterAt = (options: PlayerEntryOptions): Promise<PlayerEntryResult> => {
    const delayMs = options.delayMs ?? 0;
    if (!Number.isFinite(delayMs) || delayMs < 0) return Promise.resolve('unavailable');
    if (delayMs === 0) return this.startArrival(options);
    this.stopArrival();
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.pendingArrival = null;
        void this.startArrival(options).then(resolve);
      }, delayMs);
      this.pendingArrival = { timeout, resolve };
    });
  };
  private startArrival = (options: PlayerEntryOptions): Promise<PlayerEntryResult> => {
    const sim = this.simulation;
    const renderer = this.renderer;
    if (!sim || !renderer || sim.paused || sim.mode !== 'car')
      return Promise.resolve('unavailable');
    const plan = planVehicleArrival(options, sim, renderer.documentScale());
    if (!plan) return Promise.resolve('unavailable');
    const imageState = renderer.vehicleImageLoadState(sim.car.preset);
    if (imageState === 'failed') {
      this.stopArrival();
      return Promise.resolve('unavailable');
    }
    if (imageState === 'loading') {
      const ready = this.enterAt({ ...options, delayMs: 16 });
      this.waitingForImage = true;
      renderer.setVehicleArrivalOpacity(0);
      return ready;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const parked = this.handle.parkAt({
        xPx: plan.destination.x,
        yPx: plan.destination.y,
        angleRad: plan.headingRad,
      });
      return Promise.resolve(parked ? 'completed' : 'unavailable');
    }
    this.stopArrival();
    this.held.clear();
    this.touch = { throttle: 0, steer: 0, action: false, boost: false };
    sim.body.position = renderer.worldFromDocument(plan.start);
    sim.body.angle = plan.headingRad;
    sim.body.velocity = plan.velocity;
    sim.body.spin = 0;
    renderer.interruptFollow();
    const arrival = new VehicleArrival(plan.fadeDurationSeconds, plan.steer, plan.serviceBrake);
    this.arrival = arrival;
    renderer.beginVehicleArrivalFade();
    return new Promise((resolve) => {
      this.arrivalResolve = resolve;
    });
  };
  paintedCar: (sim?: Simulation | null) => {
    mask: ReturnType<DomCollisions['vehicleMask']>;
    shape: {
      center: Vec2;
      forward: Vec2;
      side: Vec2;
      halfLength: number;
      halfWidth: number;
    };
  } | null = (sim = this.simulation) => {
    const renderer = this.renderer;
    const collisions = this.collisions;
    if (!this.options.overlay || !sim || !renderer || !collisions || sim.mode !== 'car')
      return null;
    if (renderer.vehicleImageLoadState(sim.car.preset) !== 'ready') return null;
    const mask = collisions.vehicleMask(sim.car.preset);
    const center = plus(renderer.documentPoint(sim.body.position), renderer.carVisualOffset(sim));
    const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
    return {
      mask,
      shape: {
        center,
        forward,
        side: v(-forward.y, forward.x),
        halfLength: (mask.lengthM * renderer.documentScale()) / 2,
        halfWidth: (mask.widthM * renderer.documentScale()) / 2,
      },
    };
  };
  private carAnchor = (): CarAnchor | null => {
    if (this.renderer?.primaryVehicleOpacity === 0 || !this.options.showVehicle) return null;
    const painted = this.paintedCar();
    if (!painted) return null;
    const bounds = maskDocumentBounds(painted.mask.alpha, painted.shape);
    const offset = this.renderer?.virtualOffset() ?? v();
    const scale = this.renderer?.presentationScale() ?? 1;
    return {
      x: (bounds.x - offset.x - window.scrollX) * scale + window.scrollX,
      y: (bounds.y - offset.y - window.scrollY) * scale + window.scrollY,
      width: bounds.width * scale,
      height: bounds.height * scale,
    };
  };
  private clearEffects = () => {
    this.world?.fadeEffects();
  };
  private resetScene = () => {
    if (this.playground) this.playground.reset();
    else this.world?.resetScene();
  };
  private resetDistance = () => {
    const odometer = this.odometer;
    if (!odometer) return;
    odometer.reset();
  };
  private cycleDistanceDpi = () => {
    const odometer = this.odometer;
    if (!odometer) return emptyDistanceReadout;
    const readout = odometer.cycleDpi();
    return readout;
  };
  touchChange = (controls: Controls) => {
    this.touch = controls;
    if (
      this.options.paused ||
      !(controls.throttle || controls.steer || controls.action || controls.boost || controls.rocket)
    )
      return;
    this.runtime.activity?.();
    this.renderer?.resumeFollow();
    this.host(this.options.onDriveInput);
    if (this.options.audioEnabled) {
      this.host(this.options.onAudioInteraction);
      void this.sound?.start();
    }
  };
  readonly handle: BrowserSessionHandle = {
    focus: () => this.runtime.focus(),
    enterAt: this.enterAt,
    setSlowMo: (active, options) => {
      const slowMo = this.world?.slowMo;
      if (!slowMo) return;
      if (options) slowMo.configure(options);
      slowMo.setActive(active);
    },
    setLighting: (options) => {
      const renderer = this.renderer;
      if (!renderer) return;
      renderer.setVehicleLighting(options);
      this.host(this.options.onLightingChange, renderer.getVehicleLighting());
    },
    getLighting: () => this.renderer?.getVehicleLighting() ?? normalizeVehicleLighting(),
    toggleLight: (light) => {
      const renderer = this.renderer;
      if (renderer) {
        const next = renderer.toggleVehicleLight(light);
        this.host(this.options.onLightingChange, next);
      }
    },
    startAudio: () => {
      if (this.options.audioEnabled) void this.sound?.start();
    },
    getVehicle: (id) =>
      id ? (this.world?.getVehicle(id) ?? null) : (this.world?.focusVehicle ?? null),
    getCarAnchor: this.carAnchor,
    setPreset: (nextPreset) => {
      const world = this.world;
      if (world?.playerVehicle)
        world.configureVehicle(world.playerVehicle.id, { preset: nextPreset });
    },
    getPresetId: () => this.simulation?.car.preset.id ?? null,
    getPose: () => {
      const sim = this.simulation,
        renderer = this.renderer;
      if (!sim || !renderer || sim.mode !== 'car') return null;
      const point = renderer.documentPoint(sim.body.position);
      return { xPx: point.x, yPx: point.y, angleRad: sim.body.angle };
    },
    getPathView: () => {
      const sim = this.simulation,
        renderer = this.renderer;
      if (!sim || !renderer || sim.mode !== 'car') return null;
      const point = renderer.documentPoint(sim.body.position);
      return {
        pose: { xPx: point.x, yPx: point.y, angleRad: sim.body.angle },
        pixelsPerMeter: renderer.documentScale(),
        sceneScroll: renderer.sceneScroll(),
      };
    },
    clearEffects: this.clearEffects,
    getPlayground: () => this.playground,
    reset: this.resetScene,
    getDistance: () => this.odometer?.readout ?? emptyDistanceReadout,
    resetDistance: this.resetDistance,
    cycleDistanceDpi: this.cycleDistanceDpi,
    addLiquid: (source, options) => {
      const renderer = this.renderer;
      if (!renderer) return false;
      let point: Vec2;
      const target =
        typeof options.at === 'string' ? document.querySelector(options.at) : options.at;
      if (!target) return false;
      if (target instanceof Element) {
        const bounds = target.getBoundingClientRect(),
          offset = renderer.virtualOffset();
        point = {
          x: bounds.left + bounds.width / 2 + window.scrollX + offset.x,
          y: bounds.top + bounds.height / 2 + window.scrollY + offset.y,
        };
      } else point = { x: target.xPx, y: target.yPx };
      renderer.addLiquid(source, { ...options, at: renderer.worldFromDocument(point) });
      return true;
    },
    ejectLiquid: (kind = 'oil', color) => {
      const sim = this.simulation;
      if (sim)
        this.renderer?.ejectLiquid(sim, liquidKind(kind), color ? liquidColor(color) : undefined);
    },
    resetTo: (pose) => {
      const sim = this.simulation,
        renderer = this.renderer;
      if (
        !sim ||
        !renderer ||
        !Number.isFinite(pose.xPx) ||
        !Number.isFinite(pose.yPx) ||
        (pose.angleRad !== undefined && !Number.isFinite(pose.angleRad))
      )
        return false;
      this.stopArrival();
      this.world?.resetEffects();
      this.world?.focusVehicle?.reset();
      this.resetFrameClock();
      sim.body.position = renderer.worldFromDocument(v(pose.xPx, pose.yPx));
      sim.body.angle = pose.angleRad ?? -Math.PI / 2;
      sim.barrier = this.options.overlay && this.options.viewportWalls;
      this.held?.clear();
      this.sound?.setHorn(false);
      return true;
    },
    parkAt: (pose) => {
      const sim = this.simulation,
        renderer = this.renderer;
      if (!sim || !renderer || ![pose.xPx, pose.yPx, pose.angleRad].every(Number.isFinite))
        return false;
      this.stopArrival();
      const vehicleId = this.world?.focusVehicle?.id;
      if (vehicleId) this.playground?.zones.relocateVehicle(vehicleId);
      sim.body.position = renderer.worldFromDocument(v(pose.xPx, pose.yPx));
      sim.body.angle = pose.angleRad;
      sim.body.velocity = v();
      sim.body.spin = 0;
      this.resetFrameClock();
      this.touch = { throttle: 0, steer: 0, action: false, boost: false };
      renderer.interruptFollow();
      return true;
    },
    saveState: () => this.world?.saveState() ?? null,
    restoreState: (checkpoint) => {
      const world = this.world;
      if (!world || checkpoint.world !== world || !checkpoint.available) return false;
      this.stopArrival();
      this.held?.clear();
      this.touch = { throttle: 0, steer: 0, action: false, boost: false };
      this.sound?.setHorn(false);
      this.resetFrameClock();
      world.restoreState(checkpoint);
      this.sound?.setPreset(world.sim.car.preset);
      return true;
    },
  };

  private readInput = (): Controls => {
    const keys = readControls(this.held),
      touch = this.touch;
    return {
      throttle: touch.throttle || keys.throttle,
      steer: touch.steer || keys.steer,
      action: touch.action || keys.action,
      boost: !!touch.boost || !!keys.boost,
      slots: keys.slots,
      slotPresses: [...this.pendingSlotPresses],
      machineGun: !!keys.machineGun,
      flamethrower: !!keys.flamethrower,
      rocket: !!touch.rocket,
      ghost: !!keys.ghost || this.ghostPreview,
    };
  };

  keyDown = (event: KeyboardEvent) => {
    const scene = this.runtime.scene();
    if (!scene) return;
    const { simulation: sim, world: game, collisions } = scene;
    const renderer = game.renderer,
      held = this.held;
    const path = event.composedPath();
    const toolbar = path.some(
      (node) => node instanceof Element && node.matches('[data-jr-toolbar]'),
    );
    // Dialogs and touch widgets own their keys; toolbar buttons retain native activation.
    if (
      event.defaultPrevented ||
      (!toolbar &&
        path.some(
          (node) =>
            node instanceof Element && node.matches('[data-jr-ui],[data-jr-touch-controls]'),
        ))
    )
      return;
    if (event.metaKey || event.ctrlKey || event.altKey || isEditableTarget(event)) return;
    // Clearing and quitting remain available after Tab returns control to the page.
    if (event.code === 'KeyC' || event.code === 'Escape') {
      if (event.repeat) return;
      event.preventDefault();
      if (event.code === 'KeyC') this.resetScene();
      else {
        this.releaseInput();
        this.pauseInput();
        this.runtime.exit?.();
        this.host(this.options.onExit);
      }
      return;
    }
    if (!this.runtime.acceptsKeyboard(event)) return;
    if (this.options.paused) {
      const activatingControl =
        event.code === 'Space' &&
        path.some(
          (node) =>
            node instanceof Element &&
            !!node.closest('button,a,summary,[role="button"],[role="link"]'),
        );
      if (
        this.options.onStartRequest &&
        !activatingControl &&
        (movementKeys.has(event.code) || event.code === 'KeyH')
      ) {
        event.preventDefault();
        held.add(event.code);
        this.runtime.activity?.();
        renderer.resumeFollow();
        if (event.code === 'KeyH' && sim.mode === 'car') this.sound?.setHorn(true);
        this.host(this.options.onStartRequest);
      }
      return;
    }
    if (
      event.code === 'Space' &&
      path.some(
        (node) =>
          node instanceof Element &&
          !!node.closest('button,a,summary,[role="button"],[role="link"]'),
      )
    )
      return;
    if (movementKeys.has(event.code) || shortcutKeys.has(event.code) || event.code === 'KeyH')
      event.preventDefault();
    if (movementKeys.has(event.code) && !held.has(event.code)) renderer.resumeFollow();
    if (event.code === 'KeyH' && !held.has('KeyH') && sim.mode === 'car') this.sound?.setHorn(true);
    if (/^Digit[1-9]$/.test(event.code) && !held.has(event.code))
      this.pendingSlotPresses.add(Number(event.code.slice(-1)));
    if (movementKeys.has(event.code) || shortcutKeys.has(event.code) || event.code === 'KeyH') {
      held.add(event.code);
      if (!/^Digit[1-9]$/.test(event.code) || this.options.toolsEnabled) this.runtime.activity?.();
    }
    if (movementKeys.has(event.code) || event.code === 'KeyH') {
      if (movementKeys.has(event.code) && !event.repeat && sim.mode === 'car')
        this.host(this.options.onDriveInput);
      if (sim.mode === 'car' && this.options.audioEnabled) {
        this.host(this.options.onAudioInteraction);
        void this.sound?.start();
      }
    }
    if (event.repeat) return;
    switch (event.code) {
      case 'KeyV':
        game.slowMo.start();
        break;
      case 'KeyU': {
        const next = renderer.toggleVehicleLight('underglow');
        this.host(this.options.onLightingChange, next);
        break;
      }
      case 'KeyF':
        renderer.flashTargets((ctx, scroll) => collisions.paintTargetMask(ctx, scroll));
        break;
      case 'KeyP':
        sim.paused = !sim.paused;
        this.runtime.resetClock();
        break;
      case 'KeyB':
        if (!this.options.overlay) sim.barrier = !sim.barrier;
        break;
      case 'KeyG':
        if (!this.options.overlay) sim.gravity = !sim.gravity;
        break;
      case 'KeyZ':
        if (!this.options.overlay) renderer.deadZone = !renderer.deadZone;
        break;
    }
  };
  keyUp = (event: KeyboardEvent) => {
    const held = this.held;
    held.delete(event.code);
    if (event.code === 'KeyV') this.runtime.scene()?.world.slowMo.stop();
    if (event.code === 'KeyH') this.sound?.setHorn(false);
  };

  private allowFollow = () => this.runtime.hasInputFocus() && !this.arrival;
  private readonly neutral: Controls = { throttle: 0, steer: 0, action: false, boost: false };
  selectInput = (step: number, manualMoved: boolean): StepInput => {
    const scene = this.runtime.scene();
    if (!scene) return { controls: this.neutral };
    const sim = scene.simulation,
      renderer = scene.world.renderer;
    const live = this.runtime.hasInputFocus() ? this.readInput() : this.neutral;
    if (
      !sim.paused &&
      this.runtime.hasInputFocus() &&
      (live.throttle ||
        live.steer ||
        live.action ||
        live.boost ||
        live.rocket ||
        (this.options.toolsEnabled && live.slots?.length) ||
        this.held.has('KeyH') ||
        this.held.has('KeyV'))
    )
      this.runtime.activity?.();
    if (
      (this.arrival || this.pendingArrival) &&
      (live.throttle !== 0 ||
        live.steer !== 0 ||
        live.action ||
        live.boost ||
        live.slots?.length ||
        live.slotPresses?.length ||
        live.machineGun ||
        live.flamethrower ||
        live.rocket ||
        (live.ghost && !this.ghostPreview))
    )
      this.stopArrival();
    const arrival = this.arrival;
    const userDriven =
      this.runtime.hasInputFocus() && !manualMoved && !arrival && !this.options.automatedInput;
    let controls = this.neutral;
    let afterSource: (() => void) | undefined;
    if (manualMoved) {
      // Placement changes the pose without applying driving forces.
    } else if (arrival) {
      controls = arrival.drive(
        sim,
        renderer.documentPoint(sim.body.position),
        renderer.documentScale(),
        step,
        (point) => renderer.worldFromDocument(point),
      );
      renderer.setVehicleArrivalOpacity(arrival.opacity);
      afterSource = () => {
        if (arrival.complete) this.stopArrival('completed');
      };
    } else if (this.runtime.hasInputFocus()) controls = this.options.automatedInput ?? live;
    // The visual preview must phase the arrival's scripted inputs as well as
    // manual input, so it never hits page objects before the driver takes over.
    if (this.ghostPreview) controls = { ...controls, ghost: true };
    return {
      controls,
      userDriven,
      manualMoved,
      allowFollow: this.allowFollow,
      afterPhysics: () => {
        afterSource?.();
      },
    };
  };

  get hasArrival() {
    return this.arrival !== null;
  }
  get hornHeld() {
    return this.held.has('KeyH');
  }
  releaseInput() {
    this.held.clear();
    this.pendingSlotPresses.clear();
    this.runtime.scene()?.world.slowMo.stop();
    this.sound?.setHorn(false);
  }
  pauseInput() {
    this.runtime.resetClock();
    this.touch = { throttle: 0, steer: 0, action: false, boost: false };
  }
  beginPlacement() {
    this.stopArrival();
    this.simulation?.resetAtCurrentPose();
    this.held.clear();
    this.sound?.setHorn(false);
  }
  afterStep(manualMoved: boolean) {
    if (!manualMoved) this.pendingSlotPresses.clear();
  }
  presentationInput() {
    const game = this.world,
      sim = this.simulation;
    if (!game || !sim || sim.paused || !this.runtime.hasInputFocus()) return this.neutral;
    return this.arrival || this.options.automatedInput ? sim.lastInput : this.readInput();
  }
  dispose() {
    this.releaseInput();
    this.stopArrival();
    this.touch = { throttle: 0, steer: 0, action: false, boost: false };
  }
}
