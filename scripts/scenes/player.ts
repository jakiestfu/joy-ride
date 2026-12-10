import { GameWorld, type GameCheckpoint } from '@joy-ride/engine/engine';
import { Renderer } from '@joy-ride/engine/rendering';
import { EngineAudio } from '@joy-ride/engine/audio';
import { DomCollisions } from '@joy-ride/engine/physics';
import { PlaygroundRegistry } from '@joy-ride/engine/playground';
import { Simulation } from '@joy-ride/engine/simulation';
import { Odometer, vehicleStatusEffects, type VehiclePreset } from '@joy-ride/engine/vehicles';
import { SceneTimeline, type RecordingScene } from './model.ts';

const hz = 120;
/** Offline host: one owner for engine setup, clocks, input, seeded randomness, and reset. */
export class ScenePlayer {
  readonly world: GameWorld;
  readonly ready: Promise<void>;
  private checkpoint?: GameCheckpoint;
  private timeline: SceneTimeline;
  private step = 0;
  private timeMs = 0;
  private randomState: number;
  private originalRandom = Math.random;
  private originalNow = Object.getOwnPropertyDescriptor(performance, 'now');
  private originalDateNow = Date.now;
  private registry: PlaygroundRegistry;
  private sound: EngineAudio;
  private events: Record<string, number> = {};
  private minimumGrip = 1;
  private peakSpeed = 0;
  private turning = 0;
  private boosted = false;
  private donutSteps = 0;
  private minimumMargin = Infinity;
  private collisions: DomCollisions;
  private paintColors = new Set<string>();
  private burnoutSteps = 0;
  private chargedSteps = 0;
  private boostSteps = 0;
  private slowMoSteps = 0;
  private minimumTimeScale = 1;
  private simulationMs = 0;

  constructor(
    readonly scene: RecordingScene,
    readonly canvas: HTMLCanvasElement,
    preset: VehiclePreset,
    dark: boolean,
    seed: number,
  ) {
    this.randomState = seed >>> 0;
    Math.random = () => {
      this.randomState = (this.randomState + 0x6d2b79f5) | 0;
      let value = Math.imul(this.randomState ^ (this.randomState >>> 15), 1 | this.randomState);
      value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    Object.defineProperty(performance, 'now', { configurable: true, value: () => this.timeMs });
    Date.now = () => 1767225600000 + this.timeMs;
    this.timeline = new SceneTimeline(scene.commands);
    const targets = document.querySelector('#targets')!;
    for (const [index, target] of scene.targets.entries()) {
      const element = document.createElement(target.kind === 'button' ? 'button' : 'div');
      element.id = `target-${index}`;
      element.textContent = target.text ?? '';
      Object.assign(element.style, {
        position: 'absolute',
        left: `${target.x}px`,
        top: `${target.y}px`,
        width: `${target.width}px`,
        height: `${target.height}px`,
        font: `900 ${target.fontSize ?? 84}px/${target.height}px Arial, sans-serif`,
        whiteSpace: 'nowrap',
        color: target.textColor ?? (dark ? '#f4f4f5' : '#18181b'),
        ...(target.background
          ? {
              background: target.background,
              border: 'none',
              padding: '0',
              borderRadius: `${target.borderRadius ?? 0}px`,
            }
          : {}),
        ...(target.kind === 'wall'
          ? {
              background: dark ? '#737373' : '#a3a3a3',
              border: '2px solid currentColor',
              borderRadius: '3px',
              boxSizing: 'border-box',
            }
          : {}),
      });
      if (target.kind === 'image') {
        for (const [className, src] of [
          ['alive', target.src],
          ['crushed', target.crushedSrc],
        ]) {
          if (!src) continue;
          const image = document.createElement('img');
          image.className = className!;
          image.src = src;
          image.alt = '';
          Object.assign(image.style, { width: '100%', height: '100%', objectFit: 'contain' });
          element.append(image);
        }
      }
      targets.append(element);
    }
    this.registry = new PlaygroundRegistry(document);
    this.registry.onDiagnostic((diagnostic) => {
      throw new Error(diagnostic.message);
    });
    scene.targets.forEach((target, index) => this.registry.bind(`#target-${index}`, target.object));
    const sim = new Simulation();
    sim.setMode('car');
    sim.setPreset(preset);
    sim.barrier = false;
    sim.paused = false;
    const renderer = new Renderer(canvas, true, 'high');
    renderer.setSurfaceTone(dark ? 'dark' : 'light');
    renderer.setVehicleLighting({ headlights: false, taillights: dark, brakeLights: true });
    const collisions = (this.collisions = new DomCollisions({
      projection: renderer.documentProjection,
      sceneOffset: () => renderer.virtualOffset(),
    }));
    collisions.setPlayground(this.registry);
    collisions.setShowHealthBars(false);
    this.sound = new EngineAudio(preset, { masterVolume: 0, idleSound: false });
    this.world = new GameWorld(
      sim,
      renderer,
      new Odometer(null),
      () => this.sound,
      true,
      collisions,
      { autoPaint: false, toolsEnabled: true, vehicleDestructible: false },
    );
    this.world.registerStateParticipant('capture-random', {
      captureState: () => this.randomState,
      restoreState: (state: number) => {
        this.randomState = state;
      },
    });
    this.world.registerStateParticipant('capture-registry', this.registry);
    this.world.events.subscribe((event) => {
      const key = event.kind === 'object' ? event.type : event.kind;
      this.events[key] = (this.events[key] ?? 0) + 1;
    });
    const registry = this.registry;
    const world = this.world;
    this.ready = (async () => {
      await renderer.loadVehicleImage(preset, new AbortController().signal);
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.querySelectorAll<HTMLImageElement>('#targets img'), (image) =>
          image.decode(),
        ),
      );
      sim.body.position = renderer.world({ x: scene.spawn.x, y: scene.spawn.y });
      sim.body.angle = (-scene.spawn.angleDeg * Math.PI) / 180;
      const speed = scene.spawn.speedMps ?? 0;
      sim.body.velocity = {
        x: Math.cos(sim.body.angle) * speed,
        y: Math.sin(sim.body.angle) * speed,
      };
      sim.body.spin = scene.spawn.spin ?? 0;
      collisions.prepare(preset);
      registry.refresh();
      world.step(
        { controls: { throttle: 0, steer: 0, action: false }, allowFollow: () => false },
        0,
      );
      for (const liquid of scene.liquids ?? [])
        renderer.addLiquid(liquid.kind, {
          at: renderer.world({ x: liquid.x, y: liquid.y }),
          amount: liquid.amount,
          color: liquid.color,
          initial: true,
        });
      this.present();
      this.checkpoint = world.saveState();
    })();
  }

  advanceTo(timeMs: number) {
    if (!this.checkpoint) throw new Error('Wait for scene readiness before playback.');
    if (!Number.isFinite(timeMs) || timeMs + 1e-6 < this.timeMs)
      throw new RangeError('Scene playback moves forward; reset before seeking backwards.');
    const targetStep = Math.floor((timeMs * hz) / 1000 + 1e-7);
    while (this.step < targetStep) {
      this.timeMs = (this.step * 1000) / hz;
      const input = this.timeline.advanceTo(
        this.timeMs,
        (kind) => {
          this.world.sim.car.statusEffects.apply(kind, vehicleStatusEffects[kind]);
        },
        (command) => {
          if (command.slowMo) {
            if (command.slowMo.options) this.world.slowMo.configure(command.slowMo.options);
            this.world.slowMo.setActive(command.slowMo.active);
          }
        },
      );
      const angle = this.world.sim.body.angle;
      const seconds = this.world.advanceTime(1 / hz);
      this.world.step({ controls: input, allowFollow: () => false }, seconds);
      this.simulationMs += seconds * 1000;
      const car = this.world.sim.car;
      if (car.burnout) this.burnoutSteps++;
      if (car.boostReady) this.chargedSteps++;
      if (car.boostActive) this.boostSteps++;
      if (this.world.slowMo.speedFactor < 0.99) this.slowMoSteps++;
      this.minimumTimeScale = Math.min(this.minimumTimeScale, this.world.slowMo.speedFactor);
      car.tires.forEach((_, index) => {
        const coating = this.world.primaryVehicle.tirePaint.coating(index);
        if (coating) this.paintColors.add(coating.color);
      });
      this.minimumGrip = Math.min(
        this.minimumGrip,
        this.world.sim.car.statusEffects.factor('grip'),
      );
      this.peakSpeed = Math.max(
        this.peakSpeed,
        Math.hypot(...Object.values(this.world.sim.body.velocity)),
      );
      const { body } = this.world.sim;
      const point = this.world.renderer.screen(body.position);
      const scale = this.world.renderer.documentScale();
      const c = Math.abs(Math.cos(body.angle)),
        s = Math.abs(Math.sin(body.angle));
      const halfX =
        ((c * car.preset.geometry.lengthM + s * car.preset.geometry.widthM) * scale) / 2;
      const halfY =
        ((s * car.preset.geometry.lengthM + c * car.preset.geometry.widthM) * scale) / 2;
      this.minimumMargin = Math.min(
        this.minimumMargin,
        point.x - halfX,
        point.y - halfY,
        this.scene.viewport.width - point.x - halfX,
        this.scene.viewport.height - point.y - halfY,
      );
      this.turning += Math.abs(this.world.sim.body.angle - angle);
      this.boosted ||= this.world.sim.car.boostActive;
      if (this.world.sim.car.donuting) this.donutSteps++;
      this.step++;
      if (this.step % 2 === 0) {
        this.timeMs = (this.step * 1000) / hz;
        this.present();
      }
    }
    this.timeMs = (this.step * 1000) / hz;
    return this.status();
  }

  private present() {
    this.world.present(this.timeMs, 1 / 60, this.timeline.input, false, false, 0);
  }
  status() {
    const sim = this.world.sim;
    return {
      name: this.scene.name,
      timeMs: this.timeMs,
      physicsSteps: this.step,
      pose: this.world.renderer.screen(sim.body.position),
      angle: sim.body.angle,
      speedMps: Math.hypot(sim.body.velocity.x, sim.body.velocity.y),
      events: { ...this.events },
      minimumGrip: this.minimumGrip,
      peakSpeed: this.peakSpeed,
      turning: this.turning,
      boosted: this.boosted,
      donutSteps: this.donutSteps,
      minimumMargin: this.minimumMargin,
      complete: this.timeMs >= this.scene.durationMs,
      liquidBytes:
        this.world.renderer.managedMemoryGroups.find((group) => group.label === 'Liquids')?.bytes ??
        0,
      paintMarks: this.world.primaryVehicle.tirePaint.totalMarks,
      paintColors: this.paintColors.size,
      burnoutSteps: this.burnoutSteps,
      chargedSteps: this.chargedSteps,
      boostSteps: this.boostSteps,
      slowMoSteps: this.slowMoSteps,
      minimumTimeScale: this.minimumTimeScale,
      speedFactor: this.world.slowMo.speedFactor,
      simulationMs: this.simulationMs,
      crushes: this.events.crush ?? 0,
    };
  }
  /** Inspect artwork once per take, outside the capture/physics hot path. */
  inspect() {
    const { runs } = this.collisions.captureState().data;
    const pieces = runs.flatMap<{ detached: boolean; offset: { x: number; y: number } }>((run) =>
      run.kind === 'pushable' ? run.glyphs : run.glyphs.flatMap((glyph) => glyph.fragments ?? []),
    );
    return {
      ...this.status(),
      detachedPieces: pieces.filter((piece) => piece.detached).length,
      movedPieces: pieces.filter((piece) => Math.hypot(piece.offset.x, piece.offset.y) > 2).length,
    };
  }
  reset() {
    if (!this.checkpoint) throw new Error('Scene is not ready.');
    this.step = 0;
    this.timeMs = 0;
    this.timeline.reset();
    this.events = {};
    this.minimumGrip = 1;
    this.peakSpeed = 0;
    this.turning = 0;
    this.boosted = false;
    this.donutSteps = 0;
    this.minimumMargin = Infinity;
    this.paintColors.clear();
    this.burnoutSteps = 0;
    this.chargedSteps = 0;
    this.boostSteps = 0;
    this.slowMoSteps = 0;
    this.minimumTimeScale = 1;
    this.simulationMs = 0;
    this.sound.stop();
    this.sound = new EngineAudio(this.world.sim.car.preset, { masterVolume: 0, idleSound: false });
    this.world.restoreState(this.checkpoint);
    this.present();
  }
  dispose() {
    this.checkpoint?.dispose();
    this.world.dispose();
    this.registry.dispose();
    this.sound.stop();
    Math.random = this.originalRandom;
    Date.now = this.originalDateNow;
    if (this.originalNow) Object.defineProperty(performance, 'now', this.originalNow);
    else Reflect.deleteProperty(performance, 'now');
  }
}
