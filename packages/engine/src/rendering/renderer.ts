import { optionDefaults } from '../options/catalog';
import { FluidQualityGovernor } from './fluid/fluid-quality-governor';
import { Debris } from '../effects/debris';
import { drawDebris, debrisPainterMemory } from './debris/debris-painter';
import { VehiclePainter } from './vehicle/vehicle-painter';
import { pickupParticleOrigins } from './vehicle/pickup-particles';
import { RenderCamera } from './scene/render-camera';
import { RenderSurface } from './render-surface';
import { CarDiagnostics } from './vehicle/car-diagnostics';
import { VehicleLighting, type VehicleLightInput } from './vehicle/vehicle-lighting';
import { vehicleLightMounts } from '../vehicle/presets';
import {
  defaultVehicleLighting,
  normalizeVehicleLighting,
  type VehicleLightingOptions,
  type VehicleLightToggle,
} from './vehicle/vehicle-lighting-config';
import { worldPixelsPerMeter } from '../game/scene-geometry';
import { PageSurfaceTones } from './scene/surface-tone';
import {
  clamp,
  magnitude,
  minus,
  plus,
  rotate,
  Simulation,
  times,
  v,
  type Vec2,
} from '../vehicle/simulation';
import {
  type FluidBody,
  type FluidView,
  type FluidWall,
  type FluidQuality,
} from './fluid/fluid-config';
import type { FireMask } from './fire/fire-mask';
import { CombustionEffects } from './fire/combustion-effects';
import { VolumetricEffects, type SmokeSource } from './fluid/volumetric-effects';
import { Sparks, type SparkImpact } from './weapons/sparks';
import { VehicleDamage } from '../physics/vehicle/vehicle-damage';
import type { VehicleMask } from '../physics/vehicle/vehicle-mask';
import { recordDriveCount, recordDriveTiming } from './performance';
import { vehicleImageFootprint } from '../vehicle/image-footprint';
import { LiquidLayer } from './fluid/liquid-layer';
import type { LiquidElementSeed } from './fluid/liquid-footprint';
import {
  liquidKind,
  type LiquidColor,
  type LiquidKind,
  type LiquidSource,
  type LiquidPourOptions,
} from '../physics/liquid/liquid-config';
import { type TirePaintMark, type TirePaintSource } from './marks/tire-paint';
import { TireMarkLayers } from './marks/tire-mark-layers';
import { stepVehicleLiquids } from './vehicle/vehicle-liquid-step';
import { SkidTrackSystem } from './marks/skid-track-system';
import type { VehicleBurnFrame, VehicleEntity } from '../vehicle/vehicle-entity';
import {
  combustibleConfig,
  combustibleEmission,
  combustibleExplosionEmission,
} from '../physics/combustion/combustible';
import { type SideWeaponSprite } from './weapons/side-weapon-mount';
import {
  ScreenShake,
  crashShakeEvent,
  type ScreenShakeProfileOverrides,
} from './scene/screen-shake';
import { backgroundIsDark, type SurfaceTone } from './marks/skid-style';
import { effectResetAlpha } from './effect-reset';
import { emitVehicleTireEffects } from './vehicle/vehicle-tire-emission';
import { cloneState } from '../state/clone-state';
import { ObjectGlint } from './scene/object-glint';
import type { FireSource } from '../physics/combustion/fire-transfer';
import { electricalWeaponPalette } from './weapons/electrical-effects';
import { VehicleElectricityLayer } from './vehicle/vehicle-electricity-layer';
import { lightningRangeM } from '../vehicle/lightning';

type TrailPoint = { point: Vec2; age: number; color: string };
type PointPuff = { point: Vec2; amount: number; age: number };
type RendererEffectsInput = {
  walls?: readonly FluidWall[];
  carMask?: VehicleMask;
  tirePaintSources?:
    readonly (TirePaintSource | null)[] | ((points: readonly Vec2[]) => (TirePaintSource | null)[]);
  driven?: boolean;
  rocketCollision?: (vehicle: VehicleEntity, from: Vec2, to: Vec2, radiusPx: number) => Vec2 | null;
  bulletCollision?: (vehicle: VehicleEntity, from: Vec2, to: Vec2, radiusPx: number) => Vec2 | null;
  onGunshot?: () => void;
  flameContact?: (
    vehicle: VehicleEntity,
    from: Vec2,
    to: Vec2,
    radiusPx: number,
    seconds: number,
  ) => Vec2 | null;
  onRocketLaunch?: (point: Vec2) => void;
  onRocketImpact?: (point: Vec2) => void;
  onBulletImpact?: (point: Vec2) => void;
  maskFor?: (vehicle: VehicleEntity) => VehicleMask;
  companions?: readonly VehicleEntity[];
};
export type ManagedMemoryGroup = { label: string; bytes: number };

export class Renderer {
  /** Readiness of the sprite used by this renderer's vehicle painter. */
  vehicleImageLoadState(preset: Simulation['car']['preset']): 'ready' | 'loading' | 'failed' {
    return this.vehicles.imageLoadState(preset);
  }
  carVisualOffset(sim: Simulation) {
    return this.vehicles.carVisualOffset(sim);
  }
  get cameraLock() {
    return this.view.cameraLock;
  }
  set cameraLock(value: boolean) {
    this.view.cameraLock = value;
  }
  get cameraSmoothing() {
    return this.view.cameraSmoothing;
  }
  set cameraSmoothing(value: number) {
    this.view.cameraSmoothing = value;
  }
  get deadZone() {
    return this.view.deadZone;
  }
  set deadZone(value: boolean) {
    this.view.deadZone = value;
  }
  screen(point: Vec2) {
    return this.view.screen(point);
  }
  world(point: Vec2) {
    return this.view.world(point);
  }
  vehicleViewportPosition(point: Vec2) {
    return this.view.vehicleViewportPosition(point);
  }
  sceneScroll() {
    return this.view.sceneScroll();
  }
  get documentProjection() {
    return this.view.documentProjection;
  }
  virtualOffset() {
    return this.view.virtualOffset();
  }
  documentPoint(point: Vec2) {
    return this.view.documentPoint(point);
  }
  worldFromDocument(point: Vec2) {
    return this.view.worldFromDocument(point);
  }
  documentScale() {
    return this.view.documentScale();
  }
  viewportSize() {
    return this.view.viewportSize();
  }
  presentationScale() {
    return this.view.presentationScale();
  }
  setSlowMoZoom(scale: number) {
    this.view.slowMoZoom = scale;
  }
  setCanvasWorldScale(scale: number, maximumScale = 1.5) {
    this.view.setCanvasWorldScale(scale, maximumScale);
  }
  setCameraFrame(frame: { x: number; y: number; width: number; height: number } | null) {
    this.view.setCameraFrame(frame);
  }
  setCameraLock(enabled: boolean) {
    this.view.setCameraLock(enabled);
  }
  viewportFromDocument(point: Vec2) {
    return this.view.viewportFromDocument(point);
  }
  documentFromViewport(point: Vec2) {
    return this.view.documentFromViewport(point);
  }
  bounds() {
    return this.view.bounds();
  }
  vehicleMarkerAt(point: Vec2) {
    if (!this.showVehicleMarkers) return null;
    const document = this.view.documentFromViewport(point);
    return this.vehicles.markerAt(this.view.screen(this.view.worldFromDocument(document)));
  }
  revealVehicle(sim: Simulation) {
    this.view.revealVehicle(sim);
  }
  resumeFollow() {
    this.view.resumeFollow();
  }
  interruptFollow() {
    this.view.interruptFollow();
  }
  restorePage(sim: Simulation) {
    if (this.view.restorePage(sim)) {
      this.lastFlowCenter = null;
      this.flowVelocity = v();
    }
  }
  followDocument(sim: Simulation) {
    return this.view.followDocument(sim);
  }

  /** A host can render the parked car in DOM without drawing a duplicate live sprite. */
  primaryVehicleVisible = true;
  primaryVehicleOpacity = 1;
  beginVehicleArrivalFade() {
    this.skidTracks.beginReveal(this.skidView(), this.darkSurface());
    this.primaryVehicleOpacity = 0;
  }
  setVehicleArrivalOpacity(opacity: number) {
    this.primaryVehicleOpacity = clamp(opacity, 0, 1);
    this.skidTracks.setRevealAlpha(this.primaryVehicleOpacity, this.skidView(), this.darkSurface());
  }
  private readonly view: RenderCamera;
  private readonly surface: RenderSurface;
  private readonly vehicles: VehiclePainter;
  readonly debris = new Debris();
  private get ctx() {
    return this.surface.context;
  }
  private nextHistoryPrune = 0;
  private trailClock = 0;
  private quality: FluidQuality = optionDefaults.game.quality;
  private readonly fluidGovernor = new FluidQualityGovernor();
  private vehicleLights = new VehicleLighting();
  private surfaceTones = new PageSurfaceTones();
  private vehicleLighting: VehicleLightingOptions = { ...defaultVehicleLighting };
  setVehicleLighting(options: Partial<VehicleLightingOptions>) {
    this.vehicleLighting = normalizeVehicleLighting({ ...this.vehicleLighting, ...options });
  }
  getVehicleLighting(): VehicleLightingOptions {
    return { ...this.vehicleLighting };
  }
  toggleVehicleLight(light: VehicleLightToggle) {
    this.setVehicleLighting({
      [light]:
        light === 'underglow'
          ? this.vehicleLighting.underglow
            ? undefined
            : '#66e6ff'
          : !this.vehicleLighting[light],
    });
    return this.getVehicleLighting();
  }
  private surfaceTone: SurfaceTone = optionDefaults.game.surfaceTone;
  private trail: TrailPoint[] = [];
  private skidTracks = new SkidTrackSystem();
  private volumetrics: VolumetricEffects;
  private pointPuffs: PointPuff[] = [];
  private objectGlint: ObjectGlint | null = null;
  private showVehicleMarkers = optionDefaults.game.showVehicleMarkers;
  private tireSmokeEnabled = optionDefaults.game.tireSmoke;
  private vehicleShadowsEnabled = optionDefaults.game.vehicleShadows;
  private effectsFadeStartedAt: number | null = null;
  private wallRects: readonly FluidWall[] = [];
  private combustion: CombustionEffects;
  private sparks = new Sparks();
  private electricity: VehicleElectricityLayer;
  private liquidLayer: LiquidLayer;
  private tireMarks = new TireMarkLayers();

  /** Preload persistent document-space marks for a dense rendering benchmark. */
  seedGroundMarks(marks: readonly TirePaintMark[]) {
    if (this.overlay) this.tireMarks.seed(marks, this.particleScale());
  }
  private focusVehicle: VehicleEntity | null = null;
  private activeVehicles: readonly VehicleEntity[] = [];
  /** Focus is used by host commands; effect and draw passes receive their vehicle explicitly. */
  bindVehicle(vehicle: VehicleEntity) {
    this.focusVehicle = vehicle;
  }
  forgetVehicle(id: string) {
    this.tireMarks.forgetVehicle(id);
    this.activeVehicles = this.activeVehicles.filter((vehicle) => vehicle.id !== id);
    if (this.focusVehicle?.id === id) this.focusVehicle = null;
  }
  get rocketFlightPosition(): Vec2 | null {
    const source = this.focusVehicle?.sim.body.position ?? v();
    let closest: Vec2 | null = null;
    let distance = Infinity;
    for (const vehicle of this.activeVehicles) {
      const point = vehicle.weapons.rocket.projectile?.position;
      if (!point) continue;
      const next = magnitude(minus(point, source));
      if (next < distance) {
        closest = point;
        distance = next;
      }
    }
    return closest;
  }
  private screenShake = new ScreenShake();
  private exhaustBursts: { age: number; lifetime: number; intensity: number }[] = [];

  queueExhaustPops(pops: readonly number[]) {
    for (const amplitude of pops) {
      if (amplitude < 0.12) continue;
      this.exhaustBursts.push({
        age: 0,
        lifetime: 0.08 + amplitude * 0.11,
        intensity: 0.4 + amplitude * 0.6,
      });
    }
    if (this.exhaustBursts.length > 6) this.exhaustBursts.splice(0, this.exhaustBursts.length - 6);
  }
  private lastFlowCenter: Vec2 | null = null;
  private flowVelocity = v();

  /** Expensive only when requested: live GPU surfaces are copied GPU-to-GPU. */
  captureState() {
    const disposers: (() => void)[] = [];
    const take = <T extends { dispose: () => void } | null>(state: T): T => {
      if (state) disposers.push(() => state.dispose());
      return state;
    };
    try {
      const volumetrics = take(this.volumetrics.captureState());
      const combustion = take(this.combustion.captureState());
      const liquids = take(this.liquidLayer.captureState());
      return {
        at: performance.now(),
        data: cloneState({
          primaryVehicleVisible: this.primaryVehicleVisible,
          primaryVehicleOpacity: this.primaryVehicleOpacity,
          nextHistoryPrune: this.nextHistoryPrune,
          trailClock: this.trailClock,
          quality: this.quality,
          fluidQualityLimit: this.fluidGovernor.limit,
          vehicleLighting: this.vehicleLighting,
          surfaceTone: this.surfaceTone,
          trail: this.trail,
          pointPuffs: this.pointPuffs,
          showVehicleMarkers: this.showVehicleMarkers,
          tireSmokeEnabled: this.tireSmokeEnabled,
          vehicleShadowsEnabled: this.vehicleShadowsEnabled,
          effectsFadeStartedAt: this.effectsFadeStartedAt,
          wallRects: this.wallRects,
          exhaustBursts: this.exhaustBursts,
          lastFlowCenter: this.lastFlowCenter,
          flowVelocity: this.flowVelocity,
          debugDrive: this.debugDrive,
          previewGroundFire: this.previewGroundFire,
          previewWallSmoke: this.previewWallSmoke,
          previewSparks: this.previewSparks,
          previewDamage: this.previewDamage,
          previewOil: this.previewOil,
          previewOilSplatter: this.previewOilSplatter,
          oilSplatterPreviewSeconds: this.oilSplatterPreviewSeconds,
          sparkPreviewClock: this.sparkPreviewClock,
          damagePreviewApplied: this.damagePreviewApplied,
          groundFirePreviewLit: this.groundFirePreviewLit,
          trailLifetime: this.trailLifetime,
          fallbackSurfaceTone: this.fallbackSurfaceTone,
        }),
        camera: this.view.captureState(),
        diagnostics: this.diagnostics.captureState(),
        vehicles: this.vehicles.captureState(),
        volumetrics,
        combustion,
        liquids,
        debris: this.debris.captureState(),
        skidTracks: this.skidTracks.captureState(),
        tireMarks: this.tireMarks.captureState(),
        sparks: this.sparks.captureState(),
        screenShake: this.screenShake.captureState(),
        dispose: () => disposers.forEach((dispose) => dispose()),
      };
    } catch (error) {
      disposers.forEach((dispose) => dispose());
      throw error;
    }
  }

  restoreState(state: ReturnType<Renderer['captureState']>) {
    const previous = this.captureState();
    try {
      this.applyState(state);
    } catch (error) {
      try {
        this.applyState(previous);
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], 'Renderer checkpoint rollback failed', {
          cause: rollbackError,
        });
      }
      throw error;
    } finally {
      previous.dispose();
    }
  }

  private applyState(state: ReturnType<Renderer['captureState']>) {
    this.clearEffects();
    const data = cloneState(state.data);
    this.primaryVehicleVisible = data.primaryVehicleVisible;
    this.primaryVehicleOpacity = data.primaryVehicleOpacity;
    this.nextHistoryPrune = data.nextHistoryPrune;
    this.trailClock = data.trailClock;
    this.quality = data.quality;
    this.fluidGovernor.restoreLimit(data.fluidQualityLimit);
    this.vehicleLighting = data.vehicleLighting;
    this.surfaceTone = data.surfaceTone;
    this.trail = data.trail;
    this.pointPuffs = data.pointPuffs;
    this.showVehicleMarkers = data.showVehicleMarkers;
    this.tireSmokeEnabled = data.tireSmokeEnabled;
    this.vehicleShadowsEnabled = data.vehicleShadowsEnabled;
    this.effectsFadeStartedAt = data.effectsFadeStartedAt;
    this.wallRects = data.wallRects;
    this.exhaustBursts = data.exhaustBursts;
    this.lastFlowCenter = data.lastFlowCenter;
    this.flowVelocity = data.flowVelocity;
    this.debugDrive = data.debugDrive;
    this.previewGroundFire = data.previewGroundFire;
    this.previewWallSmoke = data.previewWallSmoke;
    this.previewSparks = data.previewSparks;
    this.previewDamage = data.previewDamage;
    this.previewOil = data.previewOil;
    this.previewOilSplatter = data.previewOilSplatter;
    this.oilSplatterPreviewSeconds = data.oilSplatterPreviewSeconds;
    this.sparkPreviewClock = data.sparkPreviewClock;
    this.damagePreviewApplied = data.damagePreviewApplied;
    this.groundFirePreviewLit = data.groundFirePreviewLit;
    this.trailLifetime = data.trailLifetime;
    this.fallbackSurfaceTone = data.fallbackSurfaceTone;
    this.view.restoreState(state.camera);
    this.diagnostics.restoreState(state.diagnostics);
    this.vehicles.restoreState(state.vehicles);
    this.volumetrics.setQuality(this.fluidGovernor.apply(this.quality));
    this.volumetrics.restoreState(state.volumetrics);
    this.combustion.setQuality(this.fluidGovernor.apply(this.quality));
    this.combustion.restoreState(state.combustion);
    this.liquidLayer.restoreState(state.liquids);
    if (state.debris) this.debris.restoreState(state.debris);
    this.skidTracks.restoreState(state.skidTracks, this.skidView(), this.darkSurface());
    this.tireMarks.restoreState(state.tireMarks);
    this.sparks.restoreState(state.sparks);
    this.screenShake.restoreState(state.screenShake);
    if (this.effectsFadeStartedAt !== null)
      this.effectsFadeStartedAt += performance.now() - state.at;
    this.view.rebaseTime(performance.now());
    this.view.restorePresentation();
  }

  get flamethrowerFiring() {
    return this.activeVehicles.some((vehicle) => vehicle.weapons.flamethrower.firing);
  }

  /** Approximate live effect payload, excluding reusable empty render targets. */
  get managedMemoryGroups(): ManagedMemoryGroup[] {
    return [
      {
        label: 'Tire marks',
        bytes:
          this.skidTracks.managedBytes +
          this.activeVehicles.reduce((sum, vehicle) => sum + vehicle.tirePaint.managedBytes, 0) +
          this.tireMarks.managedBytes,
      },
      { label: 'Smoke', bytes: this.volumetrics.smokeBytes },
      { label: 'Ghost', bytes: this.volumetrics.ghostBytes },
      {
        label: 'Fire',
        bytes: this.combustion.managedBytes,
      },
      { label: 'Liquids', bytes: this.liquidLayer.managedBytes },
      { label: 'Debris', bytes: this.debris.managedBytes + debrisPainterMemory().bytes },
      {
        label: 'Tools',
        bytes: this.activeVehicles.reduce((sum, vehicle) => sum + vehicle.weapons.managedBytes, 0),
      },
      { label: 'Sparks', bytes: this.sparks.count * 112 },
      { label: 'Points', bytes: this.pointPuffs.length * 32 },
      { label: 'Vehicle trail', bytes: this.trail.length * 48 },
    ];
  }

  get managedBytes() {
    return this.managedMemoryGroups.reduce((sum, group) => sum + group.bytes, 0);
  }
  private debugDrive =
    process.env.NODE_ENV !== 'production' &&
    new URLSearchParams(window.location.search).has('debugDrive');
  private previewGroundFire =
    process.env.NODE_ENV !== 'production' &&
    new URLSearchParams(window.location.search).has('groundFirePreview');
  private previewWallSmoke =
    process.env.NODE_ENV !== 'production' &&
    new URLSearchParams(window.location.search).has('wallSmokePreview');
  private previewSparks =
    process.env.NODE_ENV !== 'production' &&
    new URLSearchParams(window.location.search).has('sparkPreview');
  private previewDamage =
    process.env.NODE_ENV !== 'production' &&
    new URLSearchParams(window.location.search).has('damagePreview');
  private previewOil =
    process.env.NODE_ENV !== 'production' &&
    new URLSearchParams(window.location.search).has('oilPreview');
  private previewOilSplatter =
    process.env.NODE_ENV !== 'production' &&
    new URLSearchParams(window.location.search).has('oilSplatterPreview');
  private oilSplatterPreviewSeconds = 0;
  private sparkPreviewClock = 0;
  private damagePreviewApplied = false;
  private groundFirePreviewLit = false;
  private diagnostics = new CarDiagnostics();
  trailLifetime = 12;

  constructor(
    canvas: HTMLCanvasElement,
    private overlay = false,
    quality: FluidQuality = optionDefaults.game.quality,
    private canvasWorld = false,
  ) {
    this.sparks.setElectricalPalette(electricalWeaponPalette);
    this.view = new RenderCamera(overlay, canvasWorld, () => this.resize());
    this.surface = new RenderSurface(canvas, this.view, overlay, canvasWorld);
    this.combustion = new CombustionEffects(this.view, quality);
    this.volumetrics = new VolumetricEffects(this.view, quality);
    this.electricity = new VehicleElectricityLayer(this.view);
    this.liquidLayer = new LiquidLayer(this.view, quality);
    this.vehicles = new VehiclePainter(this.view);
    this.quality = quality;
    this.resize();
  }
  private get pixelSpace() {
    return this.overlay || this.canvasWorld;
  }
  /** Compile and allocate fire before the first playable frame when the session can use it. */
  prepareFire() {
    if (!this.sparks.prepare()) return false;
    return this.combustion.ensure();
  }
  setQuality(quality: FluidQuality) {
    if (quality === this.quality) return;
    this.quality = quality;
    const fluid = this.fluidGovernor.apply(quality);
    this.volumetrics.setQuality(fluid);
    this.liquidLayer.setQuality(quality);
    this.combustion.setQuality(fluid);
  }
  /** Smoke, fire, and ghost run at the configured quality or the governor's lower limit. */
  private applyFluidQuality() {
    const quality = this.fluidGovernor.apply(this.quality);
    this.volumetrics.setQuality(quality);
    this.combustion.setQuality(quality);
  }
  setTireSmokeEnabled(enabled: boolean) {
    this.tireSmokeEnabled = enabled;
  }
  setVehicleShadowsEnabled(enabled: boolean) {
    this.vehicleShadowsEnabled = enabled;
  }
  setAbsoluteViewport() {
    this.surface.setAbsoluteViewport();
  }
  setSparksEnabled(enabled: boolean) {
    this.sparks.setEnabled(enabled);
  }
  setScreenShakeEnabled(enabled: boolean) {
    this.screenShake.setEnabled(enabled);
  }
  setScreenShakeProfiles(profiles?: ScreenShakeProfileOverrides) {
    this.screenShake.setProfiles(profiles);
  }
  emitCrashShake(speedMps: number) {
    if (this.effectsFadeStartedAt !== null) return;
    const event = crashShakeEvent(speedMps);
    if (event) this.screenShake.trigger(event);
  }
  emitRocketExplosionShake(blastStrength = 1) {
    if (this.effectsFadeStartedAt === null)
      this.screenShake.trigger('rocketExplosion', Math.sqrt(Math.max(0, blastStrength)));
  }
  emitCombustibleExplosion(point: Vec2, radiusPx: number) {
    if (this.effectsFadeStartedAt !== null) return;
    this.screenShake.trigger('combustibleExplosion');
    const center = this.particlePoint(this.worldFromDocument(point));
    this.sparks.emitExplosion(center, v(), this.particleScale(), 1.2);
    this.combustion.queueBlast(
      center,
      (radiusPx * this.particleScale()) / Math.max(1, this.documentScale()),
    );
    this.emitCombustibleBlast(point, radiusPx, 0);
  }
  /** Feed the same WebGL fire field from an expanding radial ring. */
  emitCombustibleBlast(point: Vec2, radiusPx: number, age: number) {
    if (this.effectsFadeStartedAt !== null) return;
    if (!this.combustion.activateBuoyancy()) return;
    const center = this.particlePoint(this.worldFromDocument(point));
    const radius = (radiusPx * this.particleScale()) / Math.max(1, this.documentScale());
    const expansion = Math.min(1, age / 0.34);
    for (let index = 0; index < 24; index++) {
      const angle = index * Math.PI * (3 - Math.sqrt(5));
      const direction = v(Math.cos(angle), Math.sin(angle));
      this.combustion.queueStamp({
        point: plus(center, times(direction, radius * expansion * 1.05)),
        radius: Math.max(4, radius * (0.29 - expansion * 0.12)),
        flow: plus(times(direction, radius * (2.6 - expansion)), v(0, -radius * 0.4)),
        progress: 0.28 + expansion * 0.53,
        blast: true,
      });
    }
  }
  /** Point burst into the same fuel-age field used by guns, objects, and tire paths. */
  emitRocketExplosion(point: Vec2, travel: Vec2, blastStrength = 1) {
    if (this.effectsFadeStartedAt !== null) return;
    const center = this.particlePoint(this.worldFromDocument(point));
    const forward = this.particleVelocity(v(travel.x / this.view.zoom, -travel.y / this.view.zoom));
    const scale = this.particleScale();
    const power = Math.sqrt(clamp(blastStrength, 0.5, 2));
    if (this.combustion.ensure()) {
      this.combustion.queueBlast(center, scale * 2.2 * power);
      this.combustion.queueStamp({
        point: center,
        radius: scale * 0.95 * power,
        flow: v(0, -scale * 0.7),
        progress: 0.24,
        strength: 2.6,
        blast: true,
      });
    }
    for (let index = 0; index < 64; index++) {
      const angle = index * Math.PI * (3 - Math.sqrt(5)) + Math.atan2(forward.y, forward.x);
      const radius =
        scale *
        Math.sqrt((index + 0.5) / 64) *
        1.75 *
        (0.83 + 0.17 * Math.sin(index * 11.8 + point.x * 0.03)) *
        power;
      const direction = v(Math.cos(angle), Math.sin(angle));
      if (this.combustion.available)
        this.combustion.queueStamp({
          point: plus(center, times(direction, radius)),
          radius: scale * (0.38 + (index % 4) * 0.065) * power,
          flow: plus(times(direction, scale * 2.5), v(0, -scale * 0.5)),
          progress: 0.3 + (index % 5) * 0.06,
          strength: 1.7 + (index % 3) * 0.28,
          blast: true,
        });
    }
    this.sparks.emitExplosion(center, forward, scale, blastStrength);
    this.sparks.emitFireAt(center, scale * 0.5, 0.25, 14);
  }
  setDeformEnabled(enabled: boolean) {
    this.focusVehicle?.damage.setEnabled(enabled);
    if (!enabled) this.damagePreviewApplied = false;
  }
  resetVehicleDamage() {
    this.focusVehicle?.damage.reset();
  }
  emitSparks(impact: SparkImpact) {
    if (this.effectsFadeStartedAt === null) this.sparks.emit(impact);
  }
  /** Translate vehicle burn state into the shared fire field and return an explosion point. */
  emitVehicleBurn(
    vehicle: VehicleEntity,
    frame: VehicleBurnFrame,
    mask: VehicleMask,
    seconds: number,
  ): Vec2 | null {
    const sim = vehicle.sim;
    const scale = this.documentScale();
    const center = plus(this.documentPoint(sim.body.position), this.carVisualOffset(sim));
    const width = mask.lengthM * scale,
      height = mask.widthM * scale;
    const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
    const side = v(-forward.y, forward.x);
    const origin = plus(
      center,
      plus(
        times(forward, frame.burnOriginLocal.x * scale),
        times(side, frame.burnOriginLocal.y * scale),
      ),
    );
    const alpha = this.combustion.alphaFor(mask.alpha.solid);
    if (frame.stage === 'exploded') {
      if (frame.explosionStarted) this.emitCombustibleExplosion(center, Math.max(78, width * 0.7));
      if (frame.blastAge < combustibleConfig.fireballSeconds)
        this.emitSceneFire(
          {
            key: frame.key,
            alpha,
            pixelWidth: mask.alpha.columns,
            pixelHeight: mask.alpha.rows,
            x: center.x - width / 2,
            y: center.y - height / 2,
            width,
            height,
            angle: -sim.body.angle,
            origin: center,
            farthest: Math.hypot(width, height),
            ...combustibleExplosionEmission(frame.blastAge),
          },
          seconds,
        );
      if (frame.blastPulse)
        this.emitCombustibleBlast(center, Math.max(78, width * 0.7), frame.blastAge);
      return frame.explosionStarted ? center : null;
    }
    const emission = combustibleEmission(frame.health, frame.maxHealth, width, height);
    if (!emission) return null;
    this.emitSceneFire(
      {
        key: frame.key,
        alpha,
        pixelWidth: mask.alpha.columns,
        pixelHeight: mask.alpha.rows,
        x: center.x - width / 2,
        y: center.y - height / 2,
        width,
        height,
        angle: -sim.body.angle,
        origin,
        farthest: Math.hypot(width, height),
        ...emission,
      },
      seconds,
    );
    return null;
  }
  /** Whether scene fire queued during this fixed step reaches the combustion solve. */
  sceneFireDue(dt: number) {
    return this.effectsFadeStartedAt === null && this.combustion.sceneMasksDue(dt);
  }
  /** Queue an object's ink for the shared WebGL combustion field. */
  emitSceneFire(mask: FireMask, _dt = 1 / 60) {
    if (this.effectsFadeStartedAt !== null) return;
    this.combustion.queueMask(mask);
  }
  pourWorldLiquid(
    kind: LiquidKind,
    point: Vec2,
    amount: number,
    color?: LiquidColor,
    stream?: string,
  ) {
    this.liquidLayer.pourWorldLiquid(kind, point, amount, color, stream);
  }
  emitPaint(point: Vec2, radiusM: number, amount: number, color: LiquidColor, flowMps: Vec2) {
    this.liquidLayer.emitPaint(point, radiusM, amount, color, flowMps);
  }
  hasConductiveLiquidNear(sources: readonly Vec2[], radiusPx: number) {
    return this.liquidLayer.hasConductiveCandidate(sources, radiusPx);
  }
  conductLightning(sources: readonly Vec2[], radiusPx = 0) {
    return this.liquidLayer.conductLightning(sources, radiusPx);
  }
  igniteLiquidAt(point: Vec2, radiusPx: number) {
    this.liquidLayer.igniteAt(point, radiusPx);
  }
  igniteConductedLiquids(points: readonly Vec2[], radiusPx: number) {
    this.liquidLayer.igniteConducted(points, radiusPx);
  }
  igniteLiquidsFromFire(sources: readonly FireSource[]) {
    this.liquidLayer.igniteFromFire(sources);
  }
  burningLiquidSources(): FireSource[] {
    return this.liquidLayer.burningSources();
  }
  hasLiquidContact(source: LiquidSource, worldPoints: readonly Vec2[]) {
    return this.liquidLayer.hasContact(source, worldPoints);
  }
  addLiquid(source: LiquidSource, options: LiquidPourOptions) {
    this.liquidLayer.add(source, options);
  }
  syncElementLiquids(seeds: readonly LiquidElementSeed[]) {
    return this.liquidLayer.syncElements(seeds);
  }
  ejectLiquid(sim: Simulation, kind: LiquidKind = 'oil', color?: LiquidColor) {
    this.liquidLayer.pourVehicle(sim, kind, 0.65, color);
  }
  setInitialPuddles(
    puddles: readonly { kind: LiquidKind; color?: LiquidColor; point: Vec2; amount: number }[],
  ) {
    this.liquidLayer.setInitialPuddles(puddles);
  }
  setSurfaceTone(tone: SurfaceTone) {
    this.surfaceTone = tone;
  }
  private fallbackSurfaceTone = { at: -Infinity, dark: false };
  private darkSurface(): boolean {
    if (this.surfaceTone !== 'auto') return this.surfaceTone === 'dark';
    const declared = document.documentElement.dataset.jrTheme;
    if (declared === 'light' || declared === 'dark') return declared === 'dark';
    const now = performance.now();
    if (now - this.fallbackSurfaceTone.at < 80) return this.fallbackSurfaceTone.dark;
    const bodyColor = getComputedStyle(document.body).backgroundColor;
    const color =
      /rgba\([^)]*,\s*0(?:\.0+)?\s*\)/.test(bodyColor) || bodyColor === 'transparent'
        ? getComputedStyle(document.documentElement).backgroundColor
        : bodyColor;
    const dark = backgroundIsDark(color);
    this.fallbackSurfaceTone = { at: now, dark };
    return dark;
  }
  setDebugEnabled(enabled: boolean) {
    this.debugDrive =
      enabled ||
      (process.env.NODE_ENV !== 'production' &&
        new URLSearchParams(window.location.search).has('debugDrive'));
  }
  /** Fade the old smoke, tracks, and fire before releasing their data. */
  fadeEffects() {
    if (this.effectsFadeStartedAt !== null) return;
    this.effectsFadeStartedAt = performance.now();
    this.liquidLayer.clearEffects();
    this.liquidLayer.restoreInitialPuddles();
    this.volumetrics.clearSmokeSources();
    const vehicles = this.activeVehicles.length
      ? this.activeVehicles
      : this.focusVehicle
        ? [this.focusVehicle]
        : [];
    for (const vehicle of vehicles) {
      vehicle.weapons.reset();
      vehicle.tirePaint.reset();
      vehicle.pickupEffect.reset();
      vehicle.damage.reset();
    }
    this.screenShake.reset();
    this.electricity.reset();
    this.skidTracks.fade();
    this.combustion.clearTireHistory();
    this.exhaustBursts = [];
  }
  private clearEffects(clearLiquids = true) {
    this.debris.reset();
    this.electricity.reset();
    this.objectGlint?.dispose();
    this.objectGlint = null;
    this.trail = [];
    this.skidTracks.clear();
    this.volumetrics.reset();
    this.pointPuffs = [];
    for (const vehicle of this.activeVehicles.length
      ? this.activeVehicles
      : this.focusVehicle
        ? [this.focusVehicle]
        : []) {
      vehicle.pickupEffect.reset();
      vehicle.weapons.rocket.reset();
      vehicle.weapons.machineGuns.reset();
      vehicle.weapons.flamethrower.reset();
    }
    this.screenShake.reset();
    this.combustion.reset();
    this.exhaustBursts = [];
    this.sparks.reset();
    if (clearLiquids) this.liquidLayer.clearEffects();
    this.tireMarks.clear();
    this.lastFlowCenter = null;
    this.flowVelocity = v();
    this.trailClock = 0;
    this.effectsFadeStartedAt = null;
  }
  reset() {
    this.view.reset();
    this.clearEffects();
    this.liquidLayer.restoreInitialPuddles();
    this.wallRects = [];
    this.groundFirePreviewLit = false;
    this.sparkPreviewClock = 0;
    this.damagePreviewApplied = false;
    this.vehicles.reset();
    this.surface.clear();
    this.view.resetFollow();
  }
  dispose() {
    this.liquidLayer.dispose();
    this.debris.clear();
    this.electricity.dispose();
    this.vehicles.dispose();
    this.objectGlint?.dispose();
    this.surface.dispose();
    this.view.dispose();
    this.skidTracks.clear();
    this.tireMarks.clear();
    this.volumetrics.dispose();
    this.combustion.dispose();
    this.sparks.dispose();
  }
  resize() {
    const effectPixelRatio = this.surface.resize();
    this.liquidLayer.resize();
    this.volumetrics.resize(effectPixelRatio);
    this.combustion.resize(effectPixelRatio);
  }
  /** Raster materials stay at output density while the camera interpolates its zoom. */
  private rasterPixelRatio() {
    return this.canvasWorld
      ? Math.min(2, Math.round((this.view.dpr / this.view.regionScale) * 100) / 100)
      : this.view.dpr;
  }
  setShowVehicleMarkers(enabled: boolean) {
    this.showVehicleMarkers = enabled;
  }
  flashTargets(paint: (ctx: CanvasRenderingContext2D, scroll: Vec2) => void) {
    this.resize();
    this.objectGlint ??= new ObjectGlint();
    const scroll = this.sceneScroll();
    this.objectGlint.trigger(this.view.width, this.view.height, this.view.dpr, (ctx) =>
      paint(ctx, scroll),
    );
  }
  private particlePoint(worldPoint: Vec2): Vec2 {
    return this.view.particlePoint(worldPoint);
  }
  private particleScreen(point: Vec2): Vec2 {
    return this.pixelSpace ? minus(point, this.sceneScroll()) : this.screen(point);
  }
  private particleVelocity(worldVelocity: Vec2): Vec2 {
    return this.pixelSpace
      ? v(worldVelocity.x * this.view.zoom, -worldVelocity.y * this.view.zoom)
      : { ...worldVelocity };
  }
  private particleScale(): number {
    return this.view.particleScale();
  }
  /** Cosmetic feedback for object points; the world owns the accumulated score. */
  emitPoints(documentPoint: Vec2, amount: number) {
    if (amount <= 0) return;
    this.pointPuffs.push({
      point: this.particlePoint(this.worldFromDocument(documentPoint)),
      amount,
      age: 0,
    });
  }
  private fluidView(): FluidView {
    const scroll = this.sceneScroll();
    return this.pixelSpace
      ? {
          origin: v(this.view.smokeMargin - scroll.x, this.view.smokeMargin - scroll.y),
          scaleX: 1,
          scaleY: 1,
        }
      : {
          origin: v(
            this.view.width / 2 - this.view.camera.x * this.view.zoom,
            this.view.height / 2 + this.view.camera.y * this.view.zoom,
          ),
          scaleX: this.view.zoom,
          scaleY: -this.view.zoom,
        };
  }
  private flameView(): FluidView {
    const view = this.fluidView();
    return this.pixelSpace
      ? {
          ...view,
          origin: v(view.origin.x - this.view.smokeMargin, view.origin.y - this.view.smokeMargin),
        }
      : view;
  }
  private clipFluidWalls(context: CanvasRenderingContext2D) {
    if (!this.overlay) return;
    const scroll = this.sceneScroll();
    for (const wall of this.wallRects) {
      const x = wall.x - scroll.x,
        y = wall.y - scroll.y;
      if (
        wall.width <= 0 ||
        wall.height <= 0 ||
        x >= this.view.width ||
        y >= this.view.height ||
        x + wall.width <= 0 ||
        y + wall.height <= 0
      )
        continue;
      // Intersect separate inverse clips so nested or overlapping walls stay opaque.
      context.beginPath();
      context.rect(0, 0, this.view.width, this.view.height);
      context.rect(x, y, wall.width, wall.height);
      context.clip('evenodd');
    }
  }
  private stepVehicleWeapons(
    vehicle: VehicleEntity,
    dt: number,
    rocketCollision?: (
      vehicle: VehicleEntity,
      from: Vec2,
      to: Vec2,
      radiusPx: number,
    ) => Vec2 | null,
    bulletCollision?: (
      vehicle: VehicleEntity,
      from: Vec2,
      to: Vec2,
      radiusPx: number,
    ) => Vec2 | null,
    onGunshot?: () => void,
    flameContact?: (
      vehicle: VehicleEntity,
      from: Vec2,
      to: Vec2,
      radiusPx: number,
      seconds: number,
    ) => Vec2 | null,
    onRocketLaunch?: (point: Vec2) => void,
    onRocketImpact?: (point: Vec2) => void,
    onBulletImpact?: (point: Vec2) => void,
  ) {
    const sim = vehicle.sim;
    const weaponsStarted = performance.now();
    vehicle.weapons.rocket.step(
      dt,
      sim,
      (smoke) => {
        if (this.effectsFadeStartedAt !== null) return;
        this.volumetrics.emitSmoke({
          point: this.particlePoint(smoke.point),
          amount: smoke.amount,
          flow: this.particleVelocity(smoke.flow),
          radiusPx: smoke.radiusM * this.view.zoom,
          swirlPx: 10,
        });
      },
      rocketCollision
        ? (from, to, radiusM) => {
            const contact = rocketCollision(
              vehicle,
              this.documentPoint(from),
              this.documentPoint(to),
              radiusM * this.documentScale(),
            );
            return contact ? this.worldFromDocument(contact) : null;
          }
        : undefined,
      (jet) => {
        if (this.effectsFadeStartedAt !== null) return;
        this.combustion.emitJet(jet.from, jet.to, jet.flow, jet.widthM, jet.intensity, 'rocket');
      },
      onRocketLaunch,
      onRocketImpact,
      undefined,
    );
    vehicle.weapons.machineGuns.step(
      dt,
      sim,
      bulletCollision
        ? (from, to, radiusM) => {
            const contact = bulletCollision(
              vehicle,
              this.documentPoint(from),
              this.documentPoint(to),
              radiusM * this.documentScale(),
            );
            return contact ? this.worldFromDocument(contact) : null;
          }
        : undefined,
      onGunshot,
      (point, velocity) => {
        if (this.effectsFadeStartedAt === null)
          this.sparks.emitBulletImpact(this.particlePoint(point), this.particleVelocity(velocity));
        onBulletImpact?.(point);
      },
    );
    vehicle.weapons.flamethrower.step(
      dt,
      sim,
      (smoke) => {
        if (this.effectsFadeStartedAt !== null) return;
        this.volumetrics.emitSmoke({
          point: this.particlePoint(smoke.point),
          amount: smoke.amount,
          flow: this.particleVelocity(smoke.flow),
          radiusPx: smoke.radiusM * this.view.zoom,
          swirlPx: 10,
        });
      },
      flameContact
        ? (from, to, radiusM, seconds) => {
            const contact = flameContact(
              vehicle,
              this.documentPoint(from),
              this.documentPoint(to),
              radiusM * this.documentScale(),
              seconds,
            );
            return contact ? this.worldFromDocument(contact) : null;
          }
        : undefined,
      (from, to, widthM, velocity, progress) => {
        if (this.effectsFadeStartedAt !== null) return;
        const scale = this.particleScale();
        this.liquidLayer.igniteAlong(
          this.particlePoint(from),
          this.particlePoint(to),
          widthM * scale * 0.5,
        );
        if (progress > 0.3)
          this.sparks.emitFireAt(this.particlePoint(to), widthM * scale * 0.4, dt, 3);
        this.combustion.queueStamp({
          point: this.particlePoint(to),
          radius: widthM * scale,
          progress,
          flow: this.particleVelocity(velocity),
        });
      },
    );
    recordDriveTiming('weapons.step', weaponsStarted);
  }

  private sprayTirePaint(
    vehicle: VehicleEntity,
    wheel: number,
    liquidWheel: number,
    point: Vec2,
    direction: Vec2,
    radiusPx: number,
    amount: number,
    energy: number,
  ) {
    return this.liquidLayer.splatter(
      vehicle,
      wheel,
      liquidWheel,
      point,
      direction,
      radiusPx,
      amount,
      energy,
    );
  }

  advanceEffects(
    vehicle: VehicleEntity,
    dt: number,
    {
      walls = [],
      carMask,
      tirePaintSources = [],
      driven = true,
      rocketCollision,
      bulletCollision,
      onGunshot,
      flameContact,
      onRocketLaunch,
      onRocketImpact,
      onBulletImpact,
      maskFor,
      companions = [],
    }: RendererEffectsInput = {},
  ) {
    for (const puff of this.pointPuffs) puff.age += dt;
    this.pointPuffs = this.pointPuffs.filter((puff) => puff.age < 0.9);
    this.activeVehicles = [vehicle, ...companions];
    const debrisScroll = this.sceneScroll();
    if (this.debris.count)
      this.debris.step(
        dt,
        this.activeVehicles
          .filter(
            (item) => item.sim.mode === 'car' && !item.isGhost && item.sim.car.explodedAt === null,
          )
          .map((item) => {
            const center = this.particlePoint(item.sim.body.position),
              velocity = this.particleVelocity(item.sim.body.velocity),
              scale = this.particleScale();
            return {
              x: center.x,
              y: center.y,
              vx: velocity.x,
              vy: velocity.y,
              angle: -item.sim.body.angle,
              length: item.sim.car.preset.geometry.lengthM * scale,
              width: item.sim.car.preset.geometry.widthM * scale,
            };
          }),
        { x: debrisScroll.x, y: debrisScroll.y, width: this.view.width, height: this.view.height },
        walls,
      );
    this.volumetrics.stepGhost(
      dt,
      this.activeVehicles,
      walls,
      maskFor,
      this.flameView(),
      (vehicle) => this.carVisualOffset(vehicle.sim),
      (vehicle) => {
        const image = this.vehicles.imageFor(vehicle.sim.car.preset);
        if (!image) return;
        const footprint = vehicleImageFootprint(
          vehicle.sim.car.preset,
          image.naturalWidth,
          image.naturalHeight,
        );
        const damaged = vehicle.damage.spriteFor(image, footprint);
        return {
          image: damaged ?? image,
          source: damaged
            ? { x: 0, y: 0, width: damaged.width, height: damaged.height }
            : footprint.source,
        };
      },
    );
    const sim = vehicle.sim;
    this.wallRects = walls;
    this.vehicles.updateCarPose(sim, dt);
    if (this.effectsFadeStartedAt === null) {
      for (const emitterVehicle of this.activeVehicles) {
        for (const emission of emitterVehicle.liquidEmissions(dt))
          this.liquidLayer.pourVehicle(
            emitterVehicle.sim,
            liquidKind(emission.liquid as LiquidSource),
            emission.amount,
            undefined,
            emitterVehicle.id,
          );
      }
      if (this.previewOil && !this.previewOilSplatter)
        this.liquidLayer.pourVehicle(sim, 'oil', dt * 6);
    }
    for (const activeVehicle of [vehicle, ...companions])
      this.stepVehicleWeapons(
        activeVehicle,
        dt,
        rocketCollision,
        bulletCollision,
        onGunshot,
        flameContact,
        onRocketLaunch,
        onRocketImpact,
        onBulletImpact,
      );
    const { tires, companionTires } = this.liquidLayer.stepVehicles(
      vehicle,
      companions,
      dt,
      driven,
      tirePaintSources,
      this.effectsFadeStartedAt !== null,
      (mask, seconds) => this.emitSceneFire(mask, seconds),
    );
    const carScale = this.documentScale();
    const carForward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
    const car =
      sim.mode === 'car' && carMask && !vehicle.isGhost
        ? {
            mask: carMask.alpha,
            shape: {
              center: plus(this.documentPoint(sim.body.position), this.carVisualOffset(sim)),
              forward: carForward,
              side: v(-carForward.y, carForward.x),
              halfLength: (carMask.lengthM * carScale) / 2,
              halfWidth: (carMask.widthM * carScale) / 2,
            },
          }
        : undefined;
    if (this.previewDamage && !this.damagePreviewApplied && car)
      this.damagePreviewApplied = vehicle.damage.hit(
        plus(car.shape.center, times(car.shape.forward, car.shape.halfLength)),
        times(car.shape.forward, -1),
        car.shape,
        20,
        carScale,
      );
    this.electricity.step(vehicle, companions, dt, this.sparks, this.screenShake);
    for (const item of this.activeVehicles) {
      if (item.sim.mode !== 'car' || this.effectsFadeStartedAt !== null) continue;
      const mask = maskFor?.(item);
      const geometry = mask ?? item.sim.car.preset.geometry;
      for (const pulse of item.pickupEffect.active) {
        const direction = v(Math.cos(pulse.angle), Math.sin(pulse.angle));
        const flow = this.particleVelocity(rotate(direction, item.sim.body.angle));
        for (const local of pickupParticleOrigins(pulse, geometry, dt)) {
          const point = item.sim.body.world(local);
          this.sparks.pickup(
            this.particlePoint(point),
            times(flow, pulse.velocity),
            flow,
            pulse.color,
            this.particleScale(),
            Math.max(0.2, pulse.strength),
            1,
          );
        }
      }
    }
    const sparkStepStarted = performance.now();
    if (sim.mode === 'car' && magnitude(sim.body.velocity) > 0.15)
      this.sparks.disturb(
        this.particlePoint(sim.body.position),
        this.particleVelocity(sim.body.velocity),
        this.particleScale() * 2.8,
      );
    this.sparks.step(dt, { walls, car });
    recordDriveTiming('sparks.step', sparkStepStarted);
    if (this.previewSparks && sim.mode === 'car') {
      this.sparkPreviewClock += dt;
      if (this.sparkPreviewClock > 0.12) {
        this.sparkPreviewClock = 0;
        const car = this.particlePoint(sim.body.position);
        const scale = this.particleScale();
        this.emitSparks({
          point: plus(car, v(scale * 1.9, 0)),
          velocity: v(scale * 4, scale * 10),
          normal: v(-1, 0),
          pixelsPerMeter: scale,
        });
      }
    }
    const scale = this.particleScale();
    const center = this.particlePoint(sim.body.position);
    const observedVelocity = this.lastFlowCenter
      ? times(minus(center, this.lastFlowCenter), 1 / Math.max(dt, 1e-4))
      : this.particleVelocity(sim.body.velocity);
    const observedSpeed = magnitude(observedVelocity);
    const limitedVelocity =
      observedSpeed > 40 * scale
        ? times(observedVelocity, (40 * scale) / observedSpeed)
        : observedVelocity;
    this.flowVelocity = plus(
      this.flowVelocity,
      times(minus(limitedVelocity, this.flowVelocity), 1 - Math.exp(-12 * dt)),
    );
    this.lastFlowCenter = center;
    const flowVelocity = this.pixelSpace
      ? this.flowVelocity
      : v(this.flowVelocity.x * this.view.zoom, -this.flowVelocity.y * this.view.zoom);
    const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
    const flow: FluidBody | null =
      sim.mode === 'car'
        ? {
            center: plus(
              this.screen(sim.body.position),
              v(this.view.smokeMargin, this.view.smokeMargin),
            ),
            velocity: flowVelocity,
            forward,
            halfLength: sim.car.preset.geometry.lengthM * this.view.zoom * 0.46,
            // The collision footprint includes mirrors and tires. Keep the airflow
            // obstacle inside the bodywork so tire contact smoke can escape.
            halfWidth: sim.car.preset.geometry.widthM * this.view.zoom * 0.39,
            spin: -sim.body.spin,
          }
        : null;
    if (this.effectsFadeStartedAt !== null) {
      this.volumetrics.clearSmokeSources();
      this.combustion.stepTire(dt);
      this.combustion.step(
        dt,
        this.view.timeSeconds,
        vehicle.isGhost ? null : flow,
        this.wallRects,
        true,
        this.flameView(),
        this.sparks,
      );
      this.volumetrics.stepSmoke(dt, flow, this.wallRects, this.fluidView());
      return;
    }
    if (this.previewWallSmoke && this.overlay) {
      const scroll = this.sceneScroll();
      const visible = this.wallRects.filter(
        (rect) =>
          rect.x - scroll.x > 48 &&
          rect.x - scroll.x < this.view.width - 48 &&
          rect.y + rect.height / 2 - scroll.y > 30 &&
          rect.y + rect.height / 2 - scroll.y < this.view.height - 30,
      );
      const wall = visible.find((rect) => rect.x - scroll.x > this.view.width * 0.5) ?? visible[0];
      if (wall)
        this.volumetrics.emitSmoke({
          point: v(wall.x - 25, wall.y + wall.height / 2),
          amount: dt * 15,
          flow: v(210, 0),
          radiusPx: 17,
          swirlPx: 25,
        });
    }
    // Ignited tire rubber is attached to the page. The car can stir smoke
    // above it without carrying the burning footprint away.
    const fireStarted = performance.now();
    this.combustion.stepTire(dt);
    this.combustion.step(
      dt,
      this.view.timeSeconds,
      vehicle.isGhost ? null : flow,
      this.wallRects,
      false,
      this.flameView(),
      this.sparks,
    );
    recordDriveTiming('fire.step', fireStarted);
    if (!this.pixelSpace) {
      for (const point of this.trail) point.age += dt;
      this.trail = this.trail.filter((point) => point.age < this.trailLifetime);
      this.trailClock += dt;
      if (this.trailLifetime > 0 && this.trailClock >= 1 / 30) {
        this.trailClock %= 1 / 30;
        const last = this.trail.at(-1);
        if (!last || magnitude(minus(last.point, sim.body.position)) > 0.04) {
          this.trail.push({
            point: { ...sim.body.position },
            age: 0,
            color: sim.mode === 'ship' ? '#9bbcff' : sim.mode === 'brick' ? '#f6bd79' : '#8ce6c5',
          });
        }
        if (this.trail.length > 800) this.trail.shift();
      }
    }
    if (sim.mode !== 'car') {
      this.volumetrics.stepSmoke(dt, null, this.wallRects, this.fluidView());
      this.skidTracks.stop(this.skidView(), this.darkSurface(), true);
      this.combustion.clearTireHistory();
      return;
    }
    if (vehicle.isGhost) {
      this.volumetrics.stepSmoke(dt, null, this.wallRects, this.fluidView());
      this.skidTracks.stop(this.skidView(), this.darkSurface());
      this.combustion.clearTireHistory();
      return;
    }
    const boostActive = this.advanceVehicleTireEffects(
      vehicle,
      dt,
      tires,
      companionTires,
      flowVelocity,
    );
    const emberSource = this.combustion.emberSource();
    if (emberSource)
      this.sparks.emitFireAt(emberSource.point, emberSource.radius, dt, 20 * emberSource.heat);
    const smokeStarted = performance.now();
    this.volumetrics.stepSmoke(dt, flow, this.wallRects, this.fluidView());
    recordDriveTiming('smoke.step', smokeStarted);
    const dark = this.darkSurface();
    this.skidTracks.step(dt, sim, boostActive, (index) => !!vehicle.tirePaint.coating(index), {
      pixelSpace: this.pixelSpace,
      scale: this.particleScale(),
      dark,
      project: (point) => this.particlePoint(point),
      roadAt: (tire, point) =>
        !!this.overlay && this.surfaceTones.at(tire, this.viewportFromDocument(point), dark),
      view: this.skidView(),
    });
  }
  private advanceVehicleTireEffects(
    vehicle: VehicleEntity,
    dt: number,
    tires: ReturnType<typeof stepVehicleLiquids>['tires'],
    companionTires: ReturnType<typeof stepVehicleLiquids>['companionTires'],
    flowVelocity: Vec2,
  ) {
    const sim = vehicle.sim;
    const scale = this.particleScale();
    if (this.previewGroundFire && !this.groundFirePreviewLit) {
      for (const tire of sim.car.tires.filter((tire) => !tire.front)) {
        const rear = sim.body.world(tire.local);
        this.combustion.igniteTire(
          this.particlePoint(sim.body.world(plus(tire.local, v(-2.4)))),
          this.particlePoint(rear),
          sim.car.preset.geometry.tireWidthM * scale,
          18,
          0.2 * scale,
        );
      }
      this.groundFirePreviewLit = true;
    }
    const carSpeed = magnitude(sim.body.velocity);
    const travel =
      carSpeed > 0.1 ? times(sim.body.velocity, -1 / carSpeed) : rotate(v(-1), sim.body.angle);
    if (this.previewOilSplatter) {
      if (carSpeed > 0.5) this.oilSplatterPreviewSeconds = 0;
      else if (carSpeed < 0.2) this.oilSplatterPreviewSeconds += dt;
      if (this.oilSplatterPreviewSeconds < 2.25)
        this.liquidLayer.pourOilPreview(tires[0].point, dt);
    }
    const tireEmissionView = {
      zoom: this.view.zoom,
      particlePoint: (point: Vec2) => this.particlePoint(point),
      particleVelocity: (velocity: Vec2) => this.particleVelocity(velocity),
      spray: (...args: Parameters<Renderer['sprayTirePaint']>) => this.sprayTirePaint(...args),
      smoke: this.tireSmokeEnabled
        ? (source: SmokeSource) => this.volumetrics.emitSmoke(source)
        : undefined,
    };
    emitVehicleTireEffects(
      vehicle,
      tires,
      0,
      dt,
      travel,
      flowVelocity,
      tireEmissionView,
      this.previewOilSplatter &&
        carSpeed < 0.2 &&
        this.oilSplatterPreviewSeconds > 1 &&
        this.oilSplatterPreviewSeconds < 2.25,
    );
    let otherWheelOffset = tires.length;
    for (const { vehicle: other, tires: wheels } of companionTires) {
      if (!other.isGhost) {
        const otherSim = other.sim;
        const speed = magnitude(otherSim.body.velocity);
        const reverse =
          speed > 0.1
            ? times(otherSim.body.velocity, -1 / speed)
            : rotate(v(-1), otherSim.body.angle);
        emitVehicleTireEffects(
          other,
          wheels,
          otherWheelOffset,
          dt,
          reverse,
          this.particleVelocity(otherSim.body.velocity),
          tireEmissionView,
        );
      }
      otherWheelOffset += wheels.length;
    }
    if (vehicle.isGhost || sim.car.preset.sound.electric) this.exhaustBursts = [];
    for (const burst of this.exhaustBursts) {
      burst.age += dt;
      const exhaustIntensity = burst.intensity * Math.max(0, 1 - burst.age / burst.lifetime);
      if (exhaustIntensity <= 0) continue;
      const backward = rotate(v(-1, 0), sim.body.angle);
      const flow = plus(times(backward, 4 + 5 * exhaustIntensity), times(sim.body.velocity, 0.12));
      for (const outlet of this.vehicles.exhaustOutlets(sim)) {
        const point = sim.body.world(outlet);
        this.combustion.emitJet(point, point, flow, 0.13, exhaustIntensity * 0.8, 'exhaust');
        if (exhaustIntensity > 0.55) {
          const tip = plus(point, times(backward, 1.45));
          this.volumetrics.emitSmoke({
            point: this.particlePoint(tip),
            amount: dt * exhaustIntensity * 0.2,
            flow: this.particleVelocity(times(flow, 0.48)),
            radiusPx: 0.13 * this.particleScale(),
            swirlPx: 7,
          });
        }
      }
    }
    this.exhaustBursts = this.exhaustBursts.filter((burst) => burst.age < burst.lifetime);
    const boostActive = sim.car.boostActive && !vehicle.isGhost;
    if (boostActive)
      this.combustion.stepBoostFire(sim, dt, (point) => this.liquidLayer.igniteAtLocal(point));
    else this.combustion.clearTireHistory();
    return boostActive;
  }

  private skidView() {
    return {
      pixelSpace: this.pixelSpace,
      zoom: this.view.zoom,
      width: this.view.width,
      height: this.view.height,
      screen: (point: Vec2) => this.particleScreen(point),
    };
  }

  private vehicleLightInput(
    vehicle: VehicleEntity,
    dark: boolean,
    opacity: number,
  ): VehicleLightInput {
    const mounts = vehicleLightMounts(vehicle.sim.car.preset);
    const pair = (mount: { xM: number; yM: number }) =>
      [-1, 1].map((side) => v(mount.xM * this.view.zoom, side * mount.yM * this.view.zoom));
    const sim = vehicle.sim;
    const image = this.vehicles.imageFor(sim.car.preset) ?? undefined;
    const footprint = image
      ? vehicleImageFootprint(sim.car.preset, image.naturalWidth, image.naturalHeight)
      : null;
    const forwardSpeed =
      sim.body.velocity.x * Math.cos(sim.body.angle) +
      sim.body.velocity.y * Math.sin(sim.body.angle);
    const input = sim.lastInput;
    const scroll = this.sceneScroll();
    const braking = Math.max(
      input.brake ?? 0,
      input.action ? 1 : 0,
      (input.throttle < 0 && forwardSpeed > 0.5) || (input.throttle > 0 && forwardSpeed < -0.5)
        ? 1
        : 0,
    );
    return {
      center: plus(this.screen(sim.body.position), this.carVisualOffset(sim)),
      angle: -sim.body.angle,
      width: (footprint?.lengthM ?? sim.car.preset.geometry.lengthM) * this.view.zoom,
      height: (footprint?.widthM ?? sim.car.preset.geometry.widthM) * this.view.zoom,
      mounts: { headlights: pair(mounts.headlights), taillights: pair(mounts.taillights) },
      image,
      source: footprint?.source,
      dark:
        vehicle.appearance !== 'auto'
          ? vehicle.appearance === 'dark'
          : this.overlay
            ? this.surfaceTones.at(
                vehicle,
                this.viewportFromDocument(this.documentPoint(sim.body.position)),
                dark,
              )
            : dark,
      braking,
      options: this.vehicleLighting,
      opacity,
      walls: this.pixelSpace
        ? this.wallRects.map((wall) => ({
            ...wall,
            x: wall.x - scroll.x,
            y: wall.y - scroll.y,
          }))
        : [],
    };
  }

  private drawVehicleAndWeapons(
    vehicle: VehicleEntity,
    effectsAlpha: number,
    lightInput?: VehicleLightInput,
  ) {
    const drawStarted = performance.now();
    recordDriveCount('vehicle render passes');
    const sim = vehicle.sim;
    const { rocket, machineGuns, flamethrower } = vehicle.weapons;
    const c = this.ctx;
    if (vehicle.isGhost) {
      rocket.drawFlight(
        c,
        (point) => this.screen(point),
        sim.car.preset,
        this.view.zoom,
        effectsAlpha,
      );
      machineGuns.drawProjectiles(c, (point) => this.screen(point), this.view.zoom, effectsAlpha);
      recordDriveTiming('vehicle.draw', drawStarted);
      return;
    }
    const pose = this.carVisualOffset(sim);
    c.save();
    c.translate(pose.x, pose.y);
    if (sim.car.explodedAt === null) {
      this.vehicles.car(
        this.ctx,
        sim.body,
        sim,
        vehicle.damage,
        Math.max(flamethrower.openAmount, machineGuns.openAmount),
        vehicle,
      );
      const lights =
        lightInput ?? this.vehicleLightInput(vehicle, this.darkSurface(), effectsAlpha);
      this.vehicleLights.glints(c, { ...lights, center: this.screen(sim.body.position) });
    }
    let sideSprite: SideWeaponSprite | undefined;
    if (
      rocket.state !== 'idle' ||
      flamethrower.state !== 'closed' ||
      machineGuns.state !== 'closed'
    ) {
      const image = this.vehicles.imageFor(sim.car.preset);
      if (image) {
        const footprint = vehicleImageFootprint(
          sim.car.preset,
          image.naturalWidth,
          image.naturalHeight,
        );
        const damaged = vehicle.damage.spriteFor(image, footprint);
        sideSprite = {
          image: damaged ?? image,
          source: damaged
            ? { x: 0, y: 0, width: damaged.width, height: damaged.height }
            : footprint.source,
          lengthM: footprint.lengthM,
          widthM: footprint.widthM,
        };
      }
    }
    if (sim.car.explodedAt === null)
      rocket.drawMount(
        c,
        this.screen(sim.body.position),
        sim.body.angle,
        sim.car.preset,
        this.view.zoom,
        effectsAlpha,
        sideSprite,
      );
    if (sim.car.explodedAt === null && flamethrower.state !== 'closed')
      flamethrower.drawMount(
        c,
        this.screen(sim.body.position),
        sim.body.angle,
        sim.car.preset,
        this.view.zoom,
        effectsAlpha,
        sideSprite,
      );
    else if (sim.car.explodedAt === null)
      machineGuns.drawMount(
        c,
        this.screen(sim.body.position),
        sim.body.angle,
        sim.car.preset,
        this.view.zoom,
        effectsAlpha,
        sideSprite,
      );
    c.restore();
    c.save();
    this.clipFluidWalls(c);
    c.translate(pose.x, pose.y);
    if (sim.car.explodedAt === null) this.vehicles.exhaust(this.ctx, sim);
    c.restore();
    rocket.drawFlight(
      c,
      (point) => this.screen(point),
      sim.car.preset,
      this.view.zoom,
      effectsAlpha,
    );
    machineGuns.drawProjectiles(c, (point) => this.screen(point), this.view.zoom, effectsAlpha);
    recordDriveTiming('vehicle.draw', drawStarted);
  }

  private drawGroundLayers(
    c: CanvasRenderingContext2D,
    vehicle: VehicleEntity,
    companions: readonly VehicleEntity[],
    effectsAlpha: number,
  ) {
    const sim = vehicle.sim;
    if (!this.pixelSpace) {
      const { left, right, bottom, top } = this.bounds();
      for (let x = Math.floor(left / 5) * 5; x <= right; x += 5)
        this.vehicles.line(this.ctx, v(x, bottom), v(x, top), '#293c46');
      for (let y = Math.floor(bottom / 5) * 5; y <= top; y += 5)
        this.vehicles.line(this.ctx, v(left, y), v(right, y), '#293c46');
    }
    for (const item of this.trail) {
      const p = this.screen(item.point),
        remain = 1 - item.age / this.trailLifetime;
      c.globalAlpha = 0.6 * remain * remain * effectsAlpha;
      c.fillStyle = item.color;
      c.beginPath();
      c.arc(p.x, p.y, 0.8 + 1.4 * remain, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const scroll = this.sceneScroll();
    const visible = this.pixelSpace
      ? {
          left: scroll.x,
          right: scroll.x + this.view.width,
          bottom: scroll.y,
          top: scroll.y + this.view.height,
        }
      : {
          left: this.world(v(0, 0)).x,
          right: this.world(v(this.view.width, 0)).x,
          bottom: this.world(v(0, this.view.height)).y,
          top: this.world(v(0, 0)).y,
        };
    const darkSurface = this.darkSurface();
    const groundStarted = performance.now();
    this.skidTracks.draw(c, {
      pixelSpace: this.pixelSpace,
      scroll,
      width: this.view.width,
      height: this.view.height,
      ratio: this.rasterPixelRatio(),
      dark: darkSurface,
      alpha: effectsAlpha,
      visible,
      view: this.skidView(),
    });
    const tireMarksStarted = performance.now();
    const tireMarkView = {
      pixelSpace: this.pixelSpace,
      scroll,
      width: this.view.width,
      height: this.view.height,
      particleScale: this.particleScale(),
      rasterRatio: this.rasterPixelRatio(),
      zoom: this.view.zoom,
      effectsAlpha,
      screen: (point: Vec2) => this.particleScreen(point),
    };
    this.tireMarks.draw(c, [vehicle, ...companions], false, tireMarkView);
    recordDriveTiming('tireMarks.draw', tireMarksStarted);
    c.restore();
    recordDriveTiming('marks.draw', groundStarted);
    // Pools cover older marks while fresh tire ribbons pause during liquid contact.
    this.liquidLayer.draw(c, 1);
    const wetTireMarksStarted = performance.now();
    this.tireMarks.draw(c, [vehicle, ...companions], true, tireMarkView);
    recordDriveTiming('wetTireMarks.draw', wetTireMarksStarted);
    if (sim.barrier && !this.overlay) {
      c.strokeStyle = '#d4ab71';
      c.lineWidth = 2;
      c.strokeRect(3, 3, this.view.width - 6, this.view.height - 6);
    }
    return { scroll, darkSurface };
  }

  render(
    vehicle: VehicleEntity,
    time: number,
    drag?: { from: Vec2; to: Vec2 } | null,
    pageText?: {
      drawGround?: (
        ctx: CanvasRenderingContext2D,
        scroll: Vec2,
        viewport: { width: number; height: number },
      ) => void;
      draw: (
        ctx: CanvasRenderingContext2D,
        scroll: Vec2,
        viewport: { width: number; height: number },
      ) => void;
      drawDebug?: (
        ctx: CanvasRenderingContext2D,
        sim: Simulation,
        renderer: Renderer,
        damage: VehicleDamage,
      ) => void;
      drawForeground?: (
        ctx: CanvasRenderingContext2D,
        scroll: Vec2,
        viewport: { width: number; height: number },
      ) => void;
      drawHealthBars?: (
        ctx: CanvasRenderingContext2D,
        scroll: Vec2,
        viewport: { width: number; height: number },
        player: VehicleEntity,
        renderer: Renderer,
        otherVehicles: readonly VehicleEntity[],
      ) => void;
    },
    companions: readonly VehicleEntity[] = [],
  ) {
    const sim = vehicle.sim;
    const started = performance.now();
    this.resize();
    let effectsAlpha = effectResetAlpha(this.effectsFadeStartedAt, time);
    if (this.effectsFadeStartedAt !== null && effectsAlpha === 0) {
      this.clearEffects(false);
      effectsAlpha = 0;
    }
    this.view.cameraStep(sim, time);
    if (this.canvasWorld && time >= this.nextHistoryPrune) {
      this.nextHistoryPrune = time + 2000;
      const center = this.documentPoint(sim.body.position),
        radius = worldPixelsPerMeter * 100;
      const retained = {
        x: center.x - radius,
        y: center.y - radius,
        width: radius * 2,
        height: radius * 2,
      };
      this.skidTracks.pruneOutside(retained);
      this.tireMarks.pruneOutside(retained);
      this.liquidLayer.pruneOutside(retained);
    }
    const c = this.ctx;
    this.surface.clear();
    const shake = this.screenShake.sample(time);
    c.save();
    if (shake.x || shake.y) c.translate(shake.x, shake.y);
    pageText?.drawGround?.(c, this.sceneScroll(), {
      width: this.view.width,
      height: this.view.height,
    });
    const { scroll, darkSurface } = this.drawGroundLayers(c, vehicle, companions, effectsAlpha);
    const lightInputs = new Map(
      (this.primaryVehicleVisible ? [vehicle, ...companions] : companions)
        .filter(
          (other) =>
            other.sim.mode === 'car' && other.sim.car.explodedAt === null && !other.isGhost,
        )
        .map(
          (other) =>
            [
              other,
              this.vehicleLightInput(
                other,
                darkSurface,
                effectsAlpha * (other === vehicle ? this.primaryVehicleOpacity : 1),
              ),
            ] as const,
        ),
    );
    const smokeLights = [...lightInputs.values()].flatMap((input) =>
      this.vehicleLights.smokeLights(input),
    );
    if (this.pixelSpace) {
      c.save();
      c.translate(-scroll.x, -scroll.y);
      drawDebris(
        c,
        this.debris.particles,
        { x: scroll.x, y: scroll.y, width: this.view.width, height: this.view.height },
        darkSurface,
        'ground',
      );
      c.restore();
    }
    // Contact shadows belong on the ground, beneath local light spill and airborne smoke.
    for (const other of this.primaryVehicleVisible ? [vehicle, ...companions] : companions) {
      if (other.sim.mode !== 'car' || other.sim.car.explodedAt !== null || other.isGhost) continue;
      if (other === vehicle && this.primaryVehicleOpacity <= 0) continue;
      c.save();
      if (other === vehicle) c.globalAlpha *= this.primaryVehicleOpacity;
      this.vehicles.carGround(
        this.ctx,
        other.sim,
        other.damage,
        this.rasterPixelRatio(),
        this.vehicleShadowsEnabled,
      );
      c.restore();
    }
    for (const input of lightInputs.values()) this.vehicleLights.ground(c, input);
    c.save();
    const fluidDrawStarted = performance.now();
    this.clipFluidWalls(c);
    c.globalAlpha = effectsAlpha;
    c.save();
    c.translate(-this.view.smokeMargin, -this.view.smokeMargin);
    this.volumetrics.drawSmoke(
      c,
      this.fluidView(),
      smokeLights.map((light) => ({
        ...light,
        point: plus(light.point, v(this.view.smokeMargin, this.view.smokeMargin)),
      })),
      darkSurface,
    );
    c.restore();
    recordDriveTiming('smoke.draw', fluidDrawStarted);
    c.restore();
    c.globalAlpha = 1;
    pageText?.draw(c, scroll, { width: this.view.width, height: this.view.height });
    if (this.debugDrive && sim.mode === 'car' && sim.car.explodedAt === null && !vehicle.isGhost) {
      const center = this.screen(sim.body.position);
      c.save();
      c.beginPath();
      c.arc(
        center.x,
        center.y,
        lightningRangeM(sim.car.preset, this.view.width, this.documentScale()) * this.view.zoom,
        0,
        Math.PI * 2,
      );
      c.strokeStyle = darkSurface ? '#92cfff88' : '#12528e88';
      c.lineWidth = 1;
      c.setLineDash([5, 6]);
      c.stroke();
      c.fillStyle = darkSurface ? '#b7ddff' : '#12528e';
      c.font = '10px ui-monospace, monospace';
      c.fillText(
        'Lightning influence',
        center.x + 8,
        center.y -
          lightningRangeM(sim.car.preset, this.view.width, this.documentScale()) * this.view.zoom +
          14,
      );
      c.restore();
    }
    if (this.volumetrics.ghostAvailable) {
      c.save();
      c.globalAlpha = effectsAlpha;
      this.volumetrics.drawGhost(c, this.flameView(), darkSurface, smokeLights);
      c.restore();
    }
    if (this.primaryVehicleVisible && sim.mode === 'car') {
      c.save();
      c.globalAlpha *= this.primaryVehicleOpacity;
      this.drawVehicleAndWeapons(vehicle, effectsAlpha, lightInputs.get(vehicle));
      c.restore();
      if (this.debugDrive) {
        pageText?.drawDebug?.(c, sim, this, vehicle.damage);
        this.diagnostics.draw(c, sim, time, (point) => this.screen(point), {
          width: this.view.width,
          rocketState: vehicle.weapons.rocket.state,
          gunState: vehicle.weapons.machineGuns.state,
          bulletCount: vehicle.weapons.machineGuns.projectileCount,
          fluidEngine: this.volumetrics.smokeResolution.engine,
          quality: this.quality,
          fluidCols: this.volumetrics.smokeResolution.cols,
          fluidRows: this.volumetrics.smokeResolution.rows,
          fireCols: this.combustion.resolution?.cols ?? 0,
          fireRows: this.combustion.resolution?.rows ?? 0,
          groundedFireCount: this.combustion.count,
        });
      }
    }
    if (this.primaryVehicleVisible && sim.mode === 'ship')
      this.vehicles.ship(this.ctx, sim.body, sim);
    if (this.primaryVehicleVisible && sim.mode === 'brick') this.vehicles.brick(this.ctx, sim.body);
    for (const companion of companions) {
      const other = companion.sim;
      if (other.mode !== 'car') continue;
      this.drawVehicleAndWeapons(companion, effectsAlpha, lightInputs.get(companion));
      if (other.car.explodedAt !== null) continue;
      const point = this.screen(other.body.position);
      c.save();
      c.font = '600 10px ui-monospace, monospace';
      c.textAlign = 'center';
      const label = companion.label;
      if (!label) continue;
      const labelWidth = Math.max(30, Math.ceil(c.measureText(label).width) + 14);
      c.fillStyle = 'rgba(24, 27, 30, 0.88)';
      c.fillRect(point.x - labelWidth / 2, point.y - 37, labelWidth, 16);
      c.fillStyle = '#f5f2ec';
      c.fillText(label, point.x, point.y - 25);
      c.restore();
    }
    if (this.pixelSpace) {
      c.save();
      c.translate(-scroll.x, -scroll.y);
      drawDebris(
        c,
        this.debris.particles,
        { x: scroll.x, y: scroll.y, width: this.view.width, height: this.view.height },
        darkSurface,
        'air',
      );
      c.restore();
    }
    // The shared field includes vehicle combustion; draw it over bodywork so
    // its smoking, smouldering, and burning stages remain visible.
    c.save();
    this.clipFluidWalls(c);
    const flameDrawStarted = performance.now();
    this.combustion.draw(c, this.flameView(), darkSurface, smokeLights);
    recordDriveTiming('flame.draw', flameDrawStarted);
    c.restore();
    this.electricity.draw(c, time, darkSurface, effectsAlpha);
    const sparkDrawStarted = performance.now();
    this.sparks.draw(
      c,
      (point) => this.particleScreen(point),
      effectsAlpha,
      { width: this.view.width, height: this.view.height },
      this.view.dpr,
      this.canvasWorld ? undefined : this.surface.canvas,
    );
    recordDriveTiming('sparks.draw', sparkDrawStarted);
    if (this.pointPuffs.length) {
      c.save();
      c.font = '700 13px ui-monospace, monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (const puff of this.pointPuffs) {
        const point = this.particleScreen(puff.point);
        const progress = puff.age / 0.9;
        c.globalAlpha = (1 - progress) * effectsAlpha;
        c.fillStyle = '#f8f4e9';
        c.strokeStyle = 'rgba(22, 24, 26, 0.85)';
        c.lineWidth = 3;
        const label = `+${puff.amount}`;
        const y = point.y - 16 - progress * 26;
        c.strokeText(label, point.x, y);
        c.fillText(label, point.x, y);
      }
      c.restore();
    }
    pageText?.drawForeground?.(c, scroll, { width: this.view.width, height: this.view.height });
    const healthDrawStarted = performance.now();
    pageText?.drawHealthBars?.(
      c,
      scroll,
      { width: this.view.width, height: this.view.height },
      vehicle,
      this,
      companions,
    );
    recordDriveTiming('health.draw', healthDrawStarted);
    if (drag) {
      const a = this.screen(drag.from),
        b = this.screen(drag.to);
      c.strokeStyle = '#ffdf93';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
    c.restore();
    this.objectGlint?.draw(c, this.view.width, this.view.height, this.darkSurface());
    this.vehicles.drawVehicleMarkers(
      this.ctx,
      this.primaryVehicleVisible ? [vehicle, ...companions] : companions,
      this.showVehicleMarkers,
    );
    this.surface.presentLockedCamera();
    this.liquidLayer.drawTextVehicles(
      [vehicle, ...companions]
        .filter(
          (candidate) =>
            (candidate !== vehicle || this.primaryVehicleVisible) &&
            candidate.sim.mode === 'car' &&
            !candidate.isGhost &&
            candidate.sim.car.explodedAt === null,
        )
        .map((candidate) => ({
          point: this.screen(candidate.sim.body.position),
          radius:
            (Math.hypot(
              candidate.sim.car.preset.geometry.lengthM,
              candidate.sim.car.preset.geometry.widthM,
            ) *
              this.view.zoom) /
              2 +
            12,
        })),
      shake,
      (context) => {
        for (const candidate of [vehicle, ...companions]) {
          if (
            (candidate === vehicle && !this.primaryVehicleVisible) ||
            candidate.sim.mode !== 'car' ||
            candidate.isGhost ||
            candidate.sim.car.explodedAt !== null
          )
            continue;
          const pose = this.carVisualOffset(candidate.sim);
          context.save();
          context.translate(pose.x, pose.y);
          this.vehicles.car(
            context,
            candidate.sim.body,
            candidate.sim,
            candidate.damage,
            Math.max(
              candidate.weapons.flamethrower.openAmount,
              candidate.weapons.machineGuns.openAmount,
            ),
          );
          context.restore();
        }
      },
    );
    recordDriveTiming('renderer.render', started);
    this.governFluidQuality(time);
  }

  /** `time` is the animation frame's timestamp, so the work since then is this frame's
   * main-thread cost. Tests can pass synthetic times; skip those. */
  private governFluidQuality(time: number) {
    const work = performance.now() - time;
    if (!(work >= 0 && work < 1000)) return;
    const running = this.volumetrics.running || this.combustion.running;
    if (!this.fluidGovernor.sample(time, work, running, this.quality)) return;
    recordDriveCount(`fluid quality limit ${this.fluidGovernor.limit}`);
    this.applyFluidQuality();
  }
}
