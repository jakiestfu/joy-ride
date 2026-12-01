import { optionDefaults, type CoreOptionsPatch } from '../options/catalog';
import { SlowMo } from './slow-mo';
import { EngineAudio } from '../audio/engine-audio';
import { sampleTireAudioContacts } from '../audio/tire-audio';
import { clampVolume, documentProximity, vehicleProximity } from '../audio/proximity';
import { EmptySceneGeometry, type SceneGeometry } from './scene-geometry';
import type { Renderer } from '../rendering/renderer';
import { recordDriveTiming } from '../rendering/performance';
import { Odometer } from '../vehicle/odometer';
import { flamethrowerProfile, type VehiclePreset } from '../vehicle/presets';
import { normalizeVehicleSlots, type VehicleSlots } from '../vehicle/slots';
import type { Appearance } from '../authoring/config/schema';
import { attractorRadiusM } from '../physics/zones/attractor';
import { lightningProfile, lightningRangeM, lightningTargetScore } from '../vehicle/lightning';
import { rocketAreaImpact, type AreaImpact } from '../physics/collision/area-impact';
import {
  magnitude,
  minus,
  type Controls,
  type Simulation,
  type Vec2,
  type VehicleMode,
} from '../vehicle/simulation';
import { VehicleEntity } from '../vehicle/vehicle-entity';
import { projectileVehicleHit, resolveVehicleContacts } from '../physics/vehicle/vehicle-contacts';
import {
  combustibleAudioLevel,
  combustibleConfig,
  combustibleDamage,
  type CombustibleStage,
} from '../physics/combustion/combustible';
import { GameEvents, type GameEvent } from './game-events';
import { cloneState } from '../state/clone-state';
import { resolveCoreOptions } from '../options/runtime-options';
import {
  MaterialInteractions,
  type ConductiveDomain,
  type HeatDomain,
} from './material-interactions';

export type GameState = {
  mode: VehicleMode;
  presetId: string;
  position: Vec2;
  speed: number;
  angle: number;
  spin: number;
  paused: boolean;
  health: number;
  maxHealth: number;
  burnStage: CombustibleStage;
  points: number;
};

export type StepInput = {
  controls?: Controls;
  userDriven?: boolean;
  manualMoved?: boolean;
  /** Post-physics callbacks run before contacts. */
  afterPhysics?: () => void;
  allowFollow?: () => boolean;
};

export type VehicleSpawn = {
  id: string;
  sim: Simulation;
  label?: string;
  control: { kind: 'player' } | { kind: 'parked' };
};

const neutralControls: Controls = { throttle: 0, steer: 0, action: false, boost: false };

type SceneState = {
  extensions: Map<string, unknown>;
  vehicles: ReturnType<VehicleEntity['captureState']>[];
  playerVehicleId: string | null;
  deformationEnabled: boolean;
  vehicleDestructible: boolean;
  toolsEnabled: boolean;
  slowMo: ReturnType<SlowMo['captureState']>;
  renderer: ReturnType<Renderer['captureState']>;
  materialInteractions: ReturnType<MaterialInteractions['captureState']>;
  collisions: unknown;
  odometer: ReturnType<Odometer['captureState']>;
  events: ReturnType<GameEvents['captureState']>;
  points: number;
};

/** Reusable same-world checkpoint. Dispose it when it is no longer needed. */
export class GameCheckpoint {
  readonly version = 3;
  private disposed = false;
  constructor(
    readonly world: GameWorld,
    readonly state: SceneState,
  ) {}
  get available() {
    return !this.disposed;
  }
  restore() {
    this.world.restoreState(this);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.state.renderer.dispose();
    this.world.releaseCheckpoint(this);
  }
}

/** Framework-free owner of game systems. React only supplies browser inputs and UI sinks. */
export class GameWorld {
  private readonly stateParticipants = new Map<
    string,
    { captureState(): unknown; restoreState(state: never): void }
  >();

  registerStateParticipant<T>(
    name: string,
    participant: { captureState(): T; restoreState(state: T): void },
  ) {
    if (this.stateParticipants.has(name))
      throw new Error(`State participant already registered: ${name}`);
    this.stateParticipants.set(name, participant);
    return () => this.stateParticipants.delete(name);
  }
  readonly slowMo = new SlowMo();
  readonly events = new GameEvents();
  private readonly vehicleRegistry = new Map<string, VehicleEntity>();
  private playerVehicleId: string | null = null;
  readonly collisions: SceneGeometry;
  private readonly materialInteractions: MaterialInteractions;
  private readonly checkpoints = new Set<GameCheckpoint>();
  private readonly flameDamageThisStep = new Map<string, number>();
  private stepSeconds = 1 / 120;
  private destructionPoints = 0;
  private disposed = false;

  constructor(
    sim: Simulation | null,
    readonly renderer: Renderer,
    readonly odometer: Odometer,
    private readonly sound: () => EngineAudio,
    private readonly overlay: boolean,
    geometry: SceneGeometry = new EmptySceneGeometry(),
    options: CoreOptionsPatch = {},
  ) {
    const settings = resolveCoreOptions(options);
    this.vehicleDestructible = settings.vehicleDestructible;
    this.toolsEnabled = settings.toolsEnabled;
    if (sim) this.spawnVehicle({ id: 'player', sim, control: { kind: 'player' } });
    this.collisions = geometry;
    this.materialInteractions = new MaterialInteractions(geometry, renderer);
    geometry.setEvents(this.events);
    geometry.setAutoPaint?.(options.autoPaint ?? optionDefaults.game.autoPaint);
  }

  /** The browser adapter may have a player; otherwise the first car is focus. */
  get playerVehicle() {
    return this.playerVehicleId ? this.vehicleRegistry.get(this.playerVehicleId) : undefined;
  }
  get focusVehicle() {
    return this.playerVehicle ?? this.vehicleRegistry.values().next().value;
  }
  /** The player, or the focused vehicle in a world without one. */
  get primaryVehicle() {
    const vehicle = this.focusVehicle;
    if (!vehicle) throw new Error('Game world has no vehicles');
    return vehicle;
  }
  get sim() {
    return this.primaryVehicle.sim;
  }
  get damage() {
    return this.primaryVehicle.damage;
  }
  getVehicle(id: string) {
    return this.vehicleRegistry.get(id);
  }
  get cameraVehicle() {
    return this.focusVehicle;
  }
  get otherVehicles() {
    const focus = this.focusVehicle;
    return [...this.vehicleRegistry.values()].filter((vehicle) => vehicle !== focus);
  }
  get vehicles() {
    return [...this.vehicleRegistry.values()];
  }
  registerHeatDomain(domain: HeatDomain) {
    return this.materialInteractions.registerHeatDomain(domain);
  }

  registerConductiveDomain(domain: ConductiveDomain) {
    return this.materialInteractions.registerConductiveDomain(domain);
  }
  /** All live configuration paths commit here, including editor and page commands. */
  configureVehicle(
    id: string,
    changes: {
      preset?: VehiclePreset;
      appearance?: Appearance;
      slots?: VehicleSlots;
    },
  ) {
    const vehicle = this.getVehicle(id);
    if (!vehicle) return false;
    if (changes.appearance !== undefined && !['auto', 'light', 'dark'].includes(changes.appearance))
      throw new TypeError('Unknown vehicle appearance');
    const slots = changes.slots === undefined ? undefined : normalizeVehicleSlots(changes.slots);
    // Preparation may fail, so do it before changing the live entity.
    if (changes.preset) this.collisions.prepare(changes.preset);
    if (changes.preset && changes.preset !== vehicle.sim.car.preset)
      vehicle.setPreset(changes.preset);
    if (changes.appearance !== undefined) vehicle.appearance = changes.appearance;
    if (slots !== undefined) vehicle.slots = slots;
    if (vehicle === this.focusVehicle) this.projectFocusVehicle(!!changes.preset);
    return true;
  }

  private projectedSound?: EngineAudio;
  private projectedPreset?: VehiclePreset;
  private projectFocusVehicle(resetDamage = false) {
    const vehicle = this.focusVehicle;
    if (!vehicle) return;
    const sound = this.sound(),
      preset = vehicle.sim.car.preset;
    if (sound !== this.projectedSound || preset !== this.projectedPreset) {
      sound.setPreset(preset);
      this.collisions.prepare(preset);
      this.projectedSound = sound;
      this.projectedPreset = preset;
    }
    if (resetDamage) this.renderer.resetVehicleDamage();
  }
  /** Immediate effect reset for level changes. */
  resetEffects() {
    this.renderer.reset();
    this.materialInteractions.reset();
  }
  fadeEffects() {
    this.materialInteractions.reset();
    this.renderer.fadeEffects();
  }
  resetScene() {
    this.destructionPoints = 0;
    this.events.clear();
    this.collisions.reset?.();
    this.fadeEffects();
    for (const vehicle of this.vehicleRegistry.values()) vehicle.restoreHealth();
  }
  private deformationEnabled = true;
  private vehicleDestructible = true;
  private toolsEnabled = true;
  setVehicleDestructible(enabled: boolean) {
    this.vehicleDestructible = enabled;
    for (const vehicle of this.vehicleRegistry.values()) {
      vehicle.sim.car.destructible = enabled;
      if (!enabled) vehicle.restoreHealth();
    }
  }
  setToolsEnabled(enabled: boolean) {
    this.toolsEnabled = enabled;
    for (const vehicle of this.vehicleRegistry.values()) {
      vehicle.setControls(vehicle.controls, vehicle.controlSource, { toolsEnabled: enabled });
      if (!enabled) vehicle.weapons.reset();
    }
  }
  setDeformationEnabled(enabled: boolean) {
    this.deformationEnabled = enabled;
    for (const vehicle of this.vehicleRegistry.values()) vehicle.damage.setEnabled(enabled);
  }
  spawnVehicle({ id, sim, control, label = '' }: VehicleSpawn) {
    if (this.vehicleRegistry.has(id)) throw new Error(`Vehicle ${id} already exists`);
    if (control.kind === 'player' && this.playerVehicle)
      throw new Error('Game world already has a player vehicle');
    const vehicle = new VehicleEntity(id, sim);
    sim.car.destructible = this.vehicleDestructible;
    if (!this.vehicleDestructible) vehicle.restoreHealth();
    vehicle.damage.setEnabled(this.deformationEnabled);
    vehicle.label = label;
    vehicle.controlSource = control.kind === 'player' ? 'player' : 'scripted';
    this.vehicleRegistry.set(id, vehicle);
    if (control.kind === 'player') this.playerVehicleId = id;
    if (this.focusVehicle === vehicle) this.renderer.bindVehicle(vehicle);
    return vehicle;
  }

  removeVehicle(id: string) {
    const vehicle = this.vehicleRegistry.get(id);
    if (!vehicle) return false;
    this.vehicleRegistry.delete(id);
    if (this.playerVehicleId === id) this.playerVehicleId = null;
    this.collisions.forgetVehicle(id);
    this.renderer.forgetVehicle(id);
    vehicle.dispose();
    const focus = this.focusVehicle;
    if (focus) this.renderer.bindVehicle(focus);
    return true;
  }

  private consumeEvent = (event: GameEvent) => {
    const sound = this.sound();
    switch (event.kind) {
      case 'impact':
        sound.playCrash(event.impact.speedMps);
        this.renderer.emitSparks(event.impact);
        this.renderer.emitCrashShake(event.impact.speedMps);
        break;
      case 'scrape':
        this.renderer.emitSparks(event.impact);
        break;
      case 'crush':
        sound.playCrush();
        this.awardPoints(event.point, event.points);
        break;
      case 'combustionExplosion':
        this.awardPoints(event.point, event.points);
        sound.playCombustibleExplosion(
          this.overlay
            ? documentProximity(
                event.point,
                this.renderer.sceneScroll(),
                this.renderer.viewportSize(),
              )
            : 1,
        );
        break;
      case 'destructibleDestroyed':
        this.awardPoints(event.point, event.points);
        break;
    }
  };

  /** Shared score and floating feedback for destruction, pickups, and qualified stops. */
  awardPoints(point: Vec2, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.destructionPoints += amount;
    this.renderer.emitPoints(point, amount);
  }

  get points() {
    return this.destructionPoints;
  }
  get totalPoints() {
    return this.collisions.totalPoints;
  }

  private vehicleProjectileHit(shooter: VehicleEntity, from: Vec2, to: Vec2, radius: number) {
    let nearest: { vehicle: VehicleEntity; point: Vec2; distance: number } | null = null;
    for (const vehicle of this.vehicleRegistry.values()) {
      if (vehicle === shooter) continue;
      const point = projectileVehicleHit(
        vehicle,
        this.renderer,
        this.collisions.vehicleMask(vehicle.sim.car.preset, vehicle.damage),
        from,
        to,
        radius,
      );
      if (!point) continue;
      const distance = magnitude(minus(point, from));
      if (!nearest || distance < nearest.distance) nearest = { vehicle, point, distance };
    }
    return nearest;
  }

  private nearestProjectileTarget(shooter: VehicleEntity, from: Vec2, to: Vec2, radius: number) {
    const vehicle = this.vehicleProjectileHit(shooter, from, to, radius);
    const object = this.collisions.projectileHit(from, to, radius);
    if (vehicle && (!object || vehicle.distance < magnitude(minus(object.point, from))))
      return { vehicle: vehicle.vehicle, point: vehicle.point, object: null };
    return object ? { vehicle: null, point: object.point, object } : null;
  }

  private rocketCollision = (shooter: VehicleEntity, from: Vec2, to: Vec2, radius: number) => {
    this.collisions.setSourceVehicle?.(shooter.id);
    const strength = 1;
    const target = this.nearestProjectileTarget(shooter, from, to, radius);
    if (!target) return null;
    const impact = target.vehicle
      ? target.point
      : this.collisions.rocketImpact(from, to, radius, strength, target.object ?? undefined);
    if (impact) {
      const area = rocketAreaImpact(strength);
      const blastRadius = area.radiusPx;
      if (target.vehicle) this.collisions.applyAreaImpact?.(impact, area);
      if (area.ignite) this.renderer.igniteLiquidAt?.(impact, this.renderer.documentScale() * 2.2);
      for (const vehicle of this.vehicleRegistry.values()) {
        if (vehicle === shooter || vehicle.sim.car.explodedAt !== null || vehicle.isGhost) continue;
        const center = this.renderer.documentPoint(vehicle.sim.body.position);
        const distance = magnitude(minus(center, impact));
        const direct = vehicle === target.vehicle;
        if (!direct && distance > blastRadius) continue;
        const falloff = direct ? 1 : Math.max(0.2, 1 - (distance / blastRadius) * 0.7);
        vehicle.sim.car.damage(
          (combustibleDamage('rocket', shooter.sim.car.preset) * falloff * area.damage) / 100,
        );
        vehicle.synchronizeLifecycle();
      }
      this.renderer.emitRocketExplosionShake(strength);
      this.renderer.emitRocketExplosion(impact, minus(to, from), strength);
    }
    return impact;
  };

  private bulletCollision = (shooter: VehicleEntity, from: Vec2, to: Vec2, radius: number) => {
    this.collisions.setSourceVehicle?.(shooter.id);
    const target = this.nearestProjectileTarget(shooter, from, to, radius);
    if (!target) return null;
    if (!target.vehicle)
      return this.collisions.bulletImpact(from, to, radius, target.object ?? undefined);
    target.vehicle.sim.car.damage(combustibleDamage('bullet', shooter.sim.car.preset));
    target.vehicle.synchronizeLifecycle();
    return target.point;
  };

  /** Input, targeting, area response and water propagation share the normal fixed step. */
  private stepLightning() {
    const { renderer, collisions } = this;
    const scale = renderer.documentScale();
    for (const shooter of this.vehicleRegistry.values()) {
      const weapon = shooter.weapons.lightning;
      const fire = weapon.takeDischarge();
      if (
        (!weapon.charging && !fire) ||
        shooter.sim.mode !== 'car' ||
        shooter.isGhost ||
        shooter.lifecycleState !== 'drivable'
      )
        continue;
      const profile = lightningProfile(shooter.sim.car.preset);
      const center = renderer.documentPoint(shooter.sim.body.position),
        range =
          lightningRangeM(shooter.sim.car.preset, renderer.viewportSize?.().width, scale) * scale;
      const vehicles = [...this.vehicleRegistry.values()].filter(
        (vehicle) =>
          vehicle !== shooter &&
          vehicle.sim.mode === 'car' &&
          !vehicle.isGhost &&
          vehicle.lifecycleState === 'drivable',
      );
      const candidates = [
        ...(collisions.arcTargets?.(center, range) ?? []),
        ...vehicles.map((vehicle) => ({
          key: vehicle,
          point: renderer.documentPoint(vehicle.sim.body.position),
        })),
      ]
        .map((target) => ({
          ...target,
          distance: magnitude(minus(target.point, center)),
          score: lightningTargetScore(
            center,
            target.point,
            shooter.sim.body.angle,
            profile.forwardBias,
          ),
        }))
        .filter((target) => target.distance <= range)
        .sort((a, b) => a.score - b.score || a.distance - b.distance);
      const target = candidates[0];
      weapon.target = target ? { ...target.point } : null;
      if (!fire) continue;
      const radius = profile.impactRadiusM * scale;
      const impact: AreaImpact = {
        radiusPx: radius,
        coreRadiusPx: radius * 0.35,
        damage: profile.damage,
        impulse: profile.impulse,
        ignite: profile.ignite,
      };
      const affected = new Set<unknown>();
      const targets: Vec2[] = [];
      const paths: Vec2[][] = [];
      const retainPath = (path: Vec2[], endpoint?: Vec2) => {
        if (path.length < 2 || paths.length >= 8) return;
        const stride = Math.max(1, Math.ceil(path.length / 24));
        const samples = path.filter((_, i) => i % stride === 0);
        if (endpoint) samples.push(endpoint);
        else samples.push(path[path.length - 1]);
        paths.push(samples);
      };
      const strikeObject = (point: Vec2, direct = true) => {
        collisions.setSourceVehicle?.(shooter.id);
        const delta = minus(point, center),
          length = magnitude(delta);
        collisions.applyAreaImpact?.(
          point,
          {
            ...impact,
            impulseDirection:
              length > 0.001
                ? { x: delta.x / length, y: delta.y / length }
                : { x: Math.cos(shooter.sim.body.angle), y: -Math.sin(shooter.sim.body.angle) },
          },
          affected,
        );
        if (profile.ignite) renderer.igniteLiquidAt?.(point, radius);
        if (direct) targets.push({ ...point });
      };
      if (target) strikeObject(target.point);
      const connection = this.materialInteractions.conduct(
        target ? [center, target.point] : [center],
        scale * 0.4,
      );
      if (connection?.points.length) {
        if (profile.ignite)
          this.materialInteractions.igniteConducted(connection.points, scale * 0.7);
        let reach = range;
        for (const point of connection.points)
          reach = Math.max(reach, magnitude(minus(point, center)) + scale);
        for (const object of collisions.arcTargets?.(center, reach) ?? []) {
          const reached =
            object.bounds && connection.intersects
              ? connection.intersects(object.bounds, scale * 0.7)
              : connection.contains(object.point, scale * 0.7);
          if (affected.has(object.key) || !reached) continue;
          strikeObject(object.point, false);
          const bounds = object.bounds;
          retainPath(
            connection.pathTo(
              bounds
                ? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
                : object.point,
              bounds ? Math.hypot(bounds.width, bounds.height) / 2 + scale * 0.7 : scale * 0.7,
            ),
            object.point,
          );
          if (affected.size >= 64) break;
        }
        if (!paths.length)
          retainPath(connection.pathTo(connection.points[connection.points.length - 1]));
      }
      for (const vehicle of vehicles) {
        const point = renderer.documentPoint(vehicle.sim.body.position);
        if (
          magnitude(minus(point, center)) > range &&
          !connection?.contains(point, scale * (0.7 + vehicle.sim.car.preset.geometry.widthM * 0.5))
        )
          continue;
        const effects = vehicle.sim.car.statusEffects;
        if (effects.remaining('electrified') <= 0) {
          vehicle.sim.body.velocity.x *= profile.speedFactor;
          vehicle.sim.body.velocity.y *= profile.speedFactor;
        }
        effects.apply('electrified', {
          lifetime: { unit: 'seconds', amount: profile.statusSeconds },
          modifiers: { speed: profile.speedFactor, driveForce: profile.speedFactor },
          intensity: 'constant',
        });
        if (magnitude(minus(point, center)) <= range) targets.push(point);
        else if (connection)
          retainPath(
            connection.pathTo(point, scale * (0.7 + vehicle.sim.car.preset.geometry.widthM * 0.5)),
            point,
          );
      }
      weapon.discharge(targets, paths);
      this.sound().playElectricBolt(shooter === this.focusVehicle ? 1 : 0.55);
    }
  }

  private flameContact = (
    shooter: VehicleEntity,
    from: Vec2,
    to: Vec2,
    radius: number,
    seconds: number,
  ) => {
    this.collisions.setSourceVehicle?.(shooter.id);
    const target = this.nearestProjectileTarget(shooter, from, to, radius);
    if (target?.vehicle) {
      const spent = this.flameDamageThisStep.get(target.vehicle.id) ?? 0;
      const damage = Math.min(
        combustibleDamage('flame', shooter.sim.car.preset, seconds),
        Math.max(0, combustibleConfig.damagePerSecond * this.stepSeconds - spent),
      );
      target.vehicle.sim.car.damage(damage);
      this.flameDamageThisStep.set(target.vehicle.id, spent + damage);
      target.vehicle.synchronizeLifecycle();
      return target.point;
    }
    return this.collisions.flameContact(
      from,
      to,
      radius,
      seconds,
      flamethrowerProfile(shooter.sim.car.preset),
    );
  };

  private gunshot = () => this.sound().playGunshot();
  private rocketLaunch = (point: Vec2) =>
    this.sound().playRocketLaunch(
      this.overlay
        ? vehicleProximity(
            this.renderer.vehicleViewportPosition(point),
            this.renderer.viewportSize(),
            false,
          )
        : 1,
    );
  private rocketImpact = (point: Vec2) =>
    this.sound().playRocketExplosion(
      this.overlay
        ? vehicleProximity(
            this.renderer.vehicleViewportPosition(point),
            this.renderer.viewportSize(),
            false,
          )
        : 1,
    );
  private bulletImpact = (point: Vec2) =>
    this.sound().playBulletImpact(
      this.overlay
        ? vehicleProximity(
            this.renderer.vehicleViewportPosition(point),
            this.renderer.viewportSize(),
            false,
          )
        : 1,
    );

  /** Exactly one simulation update: input, physics, contacts, effects, audio events. */
  step(input: StepInput = {}, seconds: number) {
    const primaryVehicle = this.focusVehicle;
    if (!primaryVehicle) return;
    this.stepSeconds = seconds;
    this.flameDamageThisStep.clear();
    const started = performance.now();
    const { renderer, collisions } = this;
    const sim = primaryVehicle.sim;
    const playerVehicle = this.playerVehicle;
    const previousPosition = { ...sim.body.position };
    const previousPositions = new Map<VehicleEntity, Vec2>();
    const toolPolicy = {
      toolsEnabled: this.toolsEnabled,
    };
    for (const vehicle of this.vehicleRegistry.values()) {
      previousPositions.set(vehicle, { ...vehicle.sim.body.position });
      vehicle.synchronizeLifecycle();
      vehicle.setControls(
        vehicle === playerVehicle ? (input.controls ?? neutralControls) : neutralControls,
        vehicle === playerVehicle && input.userDriven ? 'player' : 'scripted',
        toolPolicy,
      );
      vehicle.step(
        seconds,
        vehicle === playerVehicle ? this.sound().rpm : null,
        vehicle === playerVehicle && input.manualMoved,
      );
    }
    if (playerVehicle && input.userDriven && sim.mode === 'car')
      this.odometer.add(
        magnitude(minus(sim.body.position, previousPosition)),
        renderer.documentScale(),
      );
    input.afterPhysics?.();
    recordDriveTiming('simulation.tick', started);

    const cameraSim = this.cameraVehicle?.sim ?? sim;
    const following =
      this.overlay &&
      (input.allowFollow?.() ?? true) &&
      magnitude(cameraSim.body.velocity) > 0.1 &&
      renderer.followDocument(cameraSim);
    if (sim.barrier && !this.overlay) {
      const speedBefore = { ...sim.body.velocity };
      sim.contain(renderer.bounds());
      const impactSpeed = magnitude(minus(speedBefore, sim.body.velocity));
      if (sim.mode === 'car') sim.car.takeImpact(impactSpeed);
      this.sound().playCrash(impactSpeed);
      renderer.emitCrashShake(impactSpeed);
    }
    const contactsStarted = performance.now();
    collisions.beginStep(renderer, seconds);
    recordDriveTiming('collisions.scene', contactsStarted);
    const vehicleContactsStarted = performance.now();
    for (const vehicle of this.vehicleRegistry.values()) {
      const burn = vehicle.advanceBurn(seconds);
      if (burn) {
        const point = renderer.emitVehicleBurn(
          vehicle,
          burn,
          collisions.vehicleMask(vehicle.sim.car.preset, vehicle.damage),
          seconds,
        );
        if (point) this.events.emit({ kind: 'combustionExplosion', point, points: 0 });
      }
      const origin = previousPositions.get(vehicle) ?? vehicle.sim.body.position;
      const destination = { ...vehicle.sim.body.position };
      const travel = minus(destination, origin);
      const stride = Math.max(0.25, vehicle.sim.car.preset.geometry.widthM * 0.35);
      const samples = Math.min(16, Math.max(1, Math.ceil(magnitude(travel) / stride)));
      if (samples > 1) vehicle.sim.body.position = { ...origin };
      for (let index = 1; index <= samples; index++) {
        const candidate = {
          x: origin.x + (travel.x * index) / samples,
          y: origin.y + (travel.y * index) / samples,
        };
        vehicle.sim.body.position = { ...candidate };
        collisions.stepVehicle(
          vehicle.sim,
          renderer,
          vehicle === this.cameraVehicle && vehicle.sim.barrier && following,
          vehicle.damage,
          vehicle.id,
          vehicle.isGhost,
        );
        // A wall moved the body away from the sweep. Stop at that contact.
        if (magnitude(minus(vehicle.sim.body.position, candidate)) > 0.02) break;
      }
      vehicle.synchronizeLifecycle();
    }
    recordDriveTiming('collisions.vehicles', vehicleContactsStarted);
    const attractor =
      sim.mode === 'car' &&
      sim.car.explodedAt === null &&
      primaryVehicle.controls.attractor &&
      !primaryVehicle.isGhost
        ? {
            center: renderer.documentPoint(sim.body.position),
            velocity: {
              x: sim.body.velocity.x * renderer.documentScale(),
              y: -sim.body.velocity.y * renderer.documentScale(),
            },
            radiusPx: attractorRadiusM * renderer.documentScale(),
          }
        : null;
    collisions.endStep(seconds, attractor);
    const pairContactsStarted = performance.now();
    if (this.vehicleRegistry.size > 1) {
      resolveVehicleContacts(
        this.vehicles,
        renderer,
        (vehicle) => collisions.vehicleMask(vehicle.sim.car.preset, vehicle.damage),
        (impact) => this.events.emit({ kind: 'impact', impact }),
      );
      for (const vehicle of this.vehicleRegistry.values()) vehicle.synchronizeLifecycle();
    }
    recordDriveTiming('collisions.pairs', pairContactsStarted);
    this.stepLightning();
    recordDriveTiming('collisions.step', contactsStarted);
    // Contact sparks must enter the effects pass in the same fixed step.
    this.events.drain(this.consumeEvent);
    const effectsStarted = performance.now();
    collisions.stepElementLiquids?.(
      renderer,
      input.manualMoved ? this.otherVehicles : [primaryVehicle, ...this.otherVehicles],
      seconds,
    );
    renderer.advanceEffects(primaryVehicle, seconds, {
      walls: collisions.wallRects(),
      carMask: collisions.vehicleMask(sim.car.preset, primaryVehicle.damage),
      tirePaintSources: (points) => collisions.tirePaintAt(points),
      driven: !input.manualMoved,
      rocketCollision: this.rocketCollision,
      bulletCollision: this.bulletCollision,
      onGunshot: this.gunshot,
      flameContact: this.flameContact,
      onRocketLaunch: this.rocketLaunch,
      onRocketImpact: this.rocketImpact,
      onBulletImpact: this.bulletImpact,
      maskFor: (vehicle) => collisions.vehicleMask(vehicle.sim.car.preset, vehicle.damage),
      companions: this.otherVehicles,
    });
    const materialStarted = performance.now();
    this.materialInteractions.stepFire(seconds);
    recordDriveTiming('materials.fire', materialStarted);
    const rocketPosition = renderer.rocketFlightPosition;
    const sound = this.sound();
    sound.setRocketFlightProximity(
      rocketPosition
        ? this.overlay
          ? vehicleProximity(
              renderer.vehicleViewportPosition(rocketPosition),
              renderer.viewportSize(),
              false,
            )
          : 1
        : 0,
    );
    sound.setBurningFireProximity(
      Math.max(
        collisions.burningProximity(renderer.documentPoint(sim.body.position)),
        sim.mode === 'car' && sim.car.explodedAt === null
          ? combustibleAudioLevel(sim.car.health, sim.car.maxHealth)
          : 0,
      ),
    );
    this.events.drain(this.consumeEvent);
    recordDriveTiming('effects.advance', effectsStarted);
  }

  /** Maps a real-time tick to game time, synchronizing camera and audio before physics. */
  advanceTime(realSeconds: number) {
    const seconds = this.slowMo.advance(realSeconds);
    this.renderer.setSlowMoZoom(this.slowMo.zoomFactor);
    this.sound().setTimeScale?.(this.slowMo.speedFactor);
    return seconds;
  }

  present(
    time: number,
    elapsed: number,
    controls: Controls,
    hornHeld: boolean,
    audioEnabled: boolean,
    masterVolume: number,
    drag?: { from: Vec2; to: Vec2 } | null,
  ) {
    const focus = this.focusVehicle;
    if (!focus) return;
    const { renderer } = this;
    const sim = focus.sim;
    this.projectFocusVehicle();
    const audibleControls = this.playerVehicle
      ? { ...controls, boost: sim.lastInput.boost }
      : { ...focus.controls, boost: sim.lastInput.boost };
    if (!document.hidden) {
      const sound = this.sound();
      const speed = sim.paused ? 0 : magnitude(sim.body.velocity);
      const tireContacts =
        sim.mode === 'car' && !sim.paused && !focus.isGhost
          ? sampleTireAudioContacts(sim, sim.lastInput.action)
          : [];
      sound.setActive(sim.mode === 'car' && audioEnabled);
      if (focus.isGhost) sound.silenceTires();
      sound.setGhostMode(!sim.paused && focus.isGhost);
      sound.setAttractor(!sim.paused && !!focus.controls.attractor && !focus.isGhost);
      let electricalLevel = 0;
      if (!sim.paused && !focus.isGhost) {
        if (focus.weapons.lightning.charging)
          electricalLevel = 0.3 + focus.weapons.lightning.charge * 0.7;
        else if (sim.car.statusEffects.remaining('electrified') > 0) electricalLevel = 0.35;
      }
      sound.setElectricCharge(electricalLevel);
      sound.setFlamethrowerFiring(!sim.paused && renderer.flamethrowerFiring);
      sound.setBoosting(!sim.paused && sim.car.boostActive);
      const interacting =
        audibleControls.throttle !== 0 ||
        audibleControls.steer !== 0 ||
        audibleControls.action ||
        hornHeld;
      sound.setProximity(
        this.overlay
          ? vehicleProximity(
              renderer.vehicleViewportPosition(sim.body.position),
              renderer.viewportSize(),
              interacting,
            )
          : 1,
      );
      sound.setMasterVolume(clampVolume(masterVolume));
      const audioStarted = performance.now();
      sound.update(
        elapsed * this.slowMo.speedFactor,
        audibleControls,
        speed,
        0,
        0,
        sim.mode === 'car' ? sim.car.boostCharge : 0,
        tireContacts,
      );
      const pops = sound.takeExhaustPops();
      if (!sim.paused && sim.mode === 'car') renderer.queueExhaustPops(pops);
      recordDriveTiming('audio.update', audioStarted);
    }
    renderer.render(focus, time, drag, this.collisions, this.otherVehicles);
  }

  snapshot(): GameState {
    const { sim } = this;
    return {
      mode: sim.mode,
      presetId: sim.car.preset.id,
      position: { ...sim.body.position },
      speed: magnitude(sim.body.velocity),
      angle: sim.body.angle,
      spin: sim.body.spin,
      paused: sim.paused,
      health: sim.car.health,
      maxHealth: sim.car.maxHealth,
      burnStage: sim.car.stage,
      points: this.destructionPoints,
    };
  }

  /** Freeze all engine-owned scene state, including live GPU fields and page objects. */
  saveState(): GameCheckpoint {
    if (this.disposed) throw new Error('Game world has been disposed');
    const vehicles = [...this.vehicleRegistry.values()].map((vehicle) => vehicle.captureState());
    const collisions = this.collisions.captureState();
    const odometer = this.odometer.captureState();
    const events = this.events.captureState();
    const renderer = this.renderer.captureState();
    let checkpoint: GameCheckpoint;
    try {
      checkpoint = new GameCheckpoint(this, {
        extensions: new Map(
          [...this.stateParticipants].map(([id, participant]) => [
            id,
            cloneState(participant.captureState()),
          ]),
        ),
        vehicles,
        playerVehicleId: this.playerVehicleId,
        deformationEnabled: this.deformationEnabled,
        vehicleDestructible: this.vehicleDestructible,
        toolsEnabled: this.toolsEnabled,
        slowMo: this.slowMo.captureState(),
        collisions,
        odometer,
        events,
        points: this.destructionPoints,
        renderer,
        materialInteractions: this.materialInteractions.captureState(),
      });
    } catch (error) {
      renderer.dispose();
      throw error;
    }
    this.checkpoints.add(checkpoint);
    return checkpoint;
  }

  restoreState(checkpoint: GameCheckpoint) {
    if (this.disposed || checkpoint.world !== this || !checkpoint.available)
      throw new Error('Checkpoint is unavailable for this game world');
    const state = checkpoint.state;
    if (
      state.vehicles.length !== this.vehicleRegistry.size ||
      state.vehicles.some((saved) => !this.vehicleRegistry.has(saved.id))
    )
      throw new Error('Checkpoint vehicle registry does not match');
    this.materialInteractions.validateState(state.materialInteractions);
    this.deformationEnabled = state.deformationEnabled;
    this.vehicleDestructible = state.vehicleDestructible;
    this.toolsEnabled = state.toolsEnabled;
    this.slowMo.restoreState(state.slowMo);
    this.sound().setTimeScale?.(this.slowMo.speedFactor);
    this.destructionPoints = state.points;
    this.playerVehicleId = state.playerVehicleId;
    const focus = this.focusVehicle;
    if (focus) this.renderer.bindVehicle(focus);
    this.renderer.restoreState(state.renderer);
    this.materialInteractions.restoreState(state.materialInteractions);
    for (const saved of state.vehicles) {
      const vehicle = this.vehicleRegistry.get(saved.id);
      if (!vehicle) throw new Error('Checkpoint vehicle is unavailable');
      vehicle.restoreState(saved);
    }
    if (focus) this.collisions.prepare(focus.sim.car.preset);
    this.collisions.restoreState(state.collisions);
    this.odometer.restoreState(state.odometer);
    this.events.restoreState(state.events);
    for (const [id, saved] of state.extensions) {
      const participant = this.stateParticipants.get(id);
      if (!participant) throw new Error(`Checkpoint state participant is unavailable: ${id}`);
      participant.restoreState(cloneState(saved) as never);
    }
  }

  releaseCheckpoint(checkpoint: GameCheckpoint) {
    this.checkpoints.delete(checkpoint);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const checkpoint of [...this.checkpoints]) checkpoint.dispose();
    this.slowMo.reset();
    this.sound().setTimeScale?.(1);
    this.events.clear();
    this.collisions.destroy();
    this.renderer.dispose();
    for (const vehicle of this.vehicleRegistry.values()) vehicle.dispose();
    this.vehicleRegistry.clear();
    this.stateParticipants.clear();
  }
}
