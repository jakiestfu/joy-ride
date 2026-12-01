import { minus, rotate, v, type Simulation, type Vec2 } from '../../vehicle/simulation';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import { flamethrowerDefaults } from '../../vehicle/presets';
import {
  liquidKind,
  type LiquidColor,
  type LiquidKind,
  type LiquidPourOptions,
  type LiquidSource,
} from '../../physics/liquid/liquid-config';
import { fireSourcePoints, type FireSource } from '../../physics/combustion/fire-transfer';
import { GroundLiquids } from './ground-liquids';
import { LiquidAuthoring } from './liquid-authoring';
import type { LiquidElementSeed } from './liquid-footprint';
import { LiquidTextVehicleLayer } from './liquid-text-vehicle-layer';
import type { RenderCamera } from '../scene/render-camera';
import type { FluidQuality } from './fluid-config';
import type { TirePaintSource } from '../marks/tire-paint';
import { stepVehicleLiquids } from '../vehicle/vehicle-liquid-step';
import type { FireMask } from '../fire/fire-mask';

/** One owner for liquid cells, authored deposits, contact, fire, and DOM text occlusion. */
export class LiquidLayer {
  private readonly fields = new GroundLiquids();
  private readonly authoring: LiquidAuthoring;
  private textVehicles: LiquidTextVehicleLayer | null = null;

  constructor(
    private readonly camera: RenderCamera,
    quality: FluidQuality,
  ) {
    this.fields.setQuality(quality);
    this.authoring = new LiquidAuthoring(this.fields, camera, camera.pixelSpace);
  }

  get managedBytes() {
    return this.fields.managedBytes;
  }

  setQuality(quality: FluidQuality) {
    this.fields.setQuality(quality);
  }

  captureState() {
    const fields = this.fields.captureState();
    try {
      return {
        fields,
        authoring: this.authoring.captureState(),
        dispose: () => fields.dispose(),
      };
    } catch (error) {
      fields.dispose();
      throw error;
    }
  }

  restoreState(state: ReturnType<LiquidLayer['captureState']>) {
    this.fields.restoreState(state.fields);
    this.authoring.restoreState(state.authoring);
  }

  clearEffects() {
    this.fields.reset();
    this.authoring.clearEffects();
  }

  restoreInitialPuddles() {
    this.authoring.restoreInitialPuddles();
  }

  dispose() {
    this.textVehicles?.dispose();
    this.textVehicles = null;
    this.fields.reset();
  }

  resize() {
    this.textVehicles?.resize(
      this.camera.width,
      this.camera.height,
      this.camera.dpr,
      this.camera.regionScale,
    );
  }

  pruneOutside(bounds: { x: number; y: number; width: number; height: number }) {
    this.fields.pruneOutside(bounds);
  }

  draw(context: CanvasRenderingContext2D, opacity: number) {
    this.fields.draw(
      context,
      (point) =>
        this.camera.pixelSpace
          ? minus(point, this.camera.sceneScroll())
          : this.camera.screen(point),
      this.camera.pixelSpace ? 1 : this.camera.zoom,
      opacity,
      { width: this.camera.width, height: this.camera.height },
    );
  }

  drawTextVehicles(
    vehicles: Parameters<LiquidTextVehicleLayer['draw']>[1],
    shake: Vec2,
    paintVehicle: Parameters<LiquidTextVehicleLayer['draw']>[3],
  ) {
    this.textVehicles?.draw(
      (point) => this.camera.viewportFromDocument(point),
      vehicles,
      shake,
      paintVehicle,
    );
  }

  pourWorldLiquid(
    kind: LiquidKind,
    point: Vec2,
    amount: number,
    color?: LiquidColor,
    stream?: string,
  ) {
    this.authoring.pourWorldLiquid(kind, point, amount, color, stream);
  }

  emitPaint(point: Vec2, radiusM: number, amount: number, color: LiquidColor, flowMps: Vec2) {
    this.fields.emit(
      'paint',
      this.camera.particlePoint(point),
      this.camera.particleScale(),
      amount,
      radiusM,
      this.camera.pixelSpace ? v(flowMps.x, -flowMps.y) : flowMps,
      color,
    );
  }

  private local(point: Vec2) {
    return this.camera.particlePoint(this.camera.worldFromDocument(point));
  }

  private get ratio() {
    return this.camera.particleScale() / this.camera.documentScale();
  }

  hasConductiveCandidate(sources: readonly Vec2[], radiusPx: number) {
    return this.fields.hasConductiveCandidate(
      sources.map((point) => this.local(point)),
      radiusPx * this.ratio,
    );
  }

  conductLightning(sources: readonly Vec2[], radiusPx = 0) {
    const local = (point: Vec2) => this.local(point);
    const documentPoint = (point: Vec2) =>
      this.camera.pixelSpace ? point : this.camera.documentPoint(point);
    const ratio = this.ratio;
    const connected = this.fields.conductAt(sources.map(local), radiusPx * ratio);
    return {
      points: connected.points.map(documentPoint),
      contains: (point: Vec2, radius = 0) => connected.contains(local(point), radius * ratio),
      intersects: (rect: { x: number; y: number; width: number; height: number }, padding = 0) => {
        const a = local(rect),
          b = local({ x: rect.x + rect.width, y: rect.y + rect.height });
        return connected.intersects(
          {
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.abs(a.x - b.x),
            height: Math.abs(a.y - b.y),
          },
          padding * ratio,
        );
      },
      pathTo: (point: Vec2, radius = 0) =>
        connected.pathTo(local(point), radius * ratio).map(documentPoint),
    };
  }

  igniteAt(point: Vec2, radiusPx: number) {
    this.fields.igniteAt(this.local(point), radiusPx * this.ratio);
  }

  igniteConducted(points: readonly Vec2[], radiusPx: number) {
    this.fields.igniteConducted(
      points.map((point) => this.local(point)),
      radiusPx * this.ratio,
    );
  }

  igniteFromFire(sources: readonly FireSource[]) {
    if (!sources.length) return;
    const byRadius = new Map<number, Vec2[]>();
    const regions = this.fields.fireContactBounds().map((local) => {
      if (this.camera.pixelSpace) return local;
      const a = this.camera.documentPoint({ x: local.x, y: local.y });
      const b = this.camera.documentPoint({
        x: local.x + local.width,
        y: local.y + local.height,
      });
      return {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        width: Math.abs(a.x - b.x),
        height: Math.abs(a.y - b.y),
      };
    });
    for (const source of sources) {
      const radius = Math.max(0, Math.round(source.radiusPx / 4) * 4);
      const points = byRadius.get(radius) ?? [];
      const samples = source.bounds
        ? regions.flatMap((region) => fireSourcePoints(source, region))
        : fireSourcePoints(source);
      for (const sample of samples) points.push(this.local(sample));
      byRadius.set(radius, points);
    }
    for (const [radius, points] of byRadius)
      this.fields.igniteConducted(points, radius * this.ratio);
  }

  burningSources(): FireSource[] {
    const heatRadiusPx = 24;
    const particleRadius = heatRadiusPx * this.ratio;
    return this.fields.burningSources(particleRadius).map((point) => ({
      point: this.camera.pixelSpace ? point : this.camera.documentPoint(point),
      radiusPx: heatRadiusPx,
      spreadSeconds: flamethrowerDefaults.spreadSeconds,
    }));
  }

  hasContact(source: LiquidSource, worldPoints: readonly Vec2[]) {
    return (
      this.fields.contacts(
        liquidKind(source),
        worldPoints.map((point) => this.camera.particlePoint(point)),
      ).length > 0
    );
  }

  add(source: LiquidSource, options: LiquidPourOptions) {
    this.authoring.addLiquid(source, options);
  }

  syncElements(seeds: readonly LiquidElementSeed[]) {
    if (this.camera.overlay) {
      const contentBounds = seeds
        .filter(
          (seed) =>
            (typeof SVGGeometryElement !== 'undefined' && seed.key instanceof SVGGeometryElement) ||
            (typeof HTMLElement !== 'undefined' &&
              seed.key instanceof HTMLElement &&
              (seed.key.childElementCount > 0 || !!seed.key.textContent?.trim())),
        )
        .map((seed) => seed.bounds);
      if (contentBounds.length && !this.textVehicles) {
        this.textVehicles = new LiquidTextVehicleLayer();
        this.textVehicles.setAbsoluteViewport();
      }
      this.textVehicles?.setBounds(contentBounds);
      this.resize();
    }
    return this.authoring.syncElementLiquids(seeds);
  }

  setInitialPuddles(
    puddles: readonly { kind: LiquidKind; color?: LiquidColor; point: Vec2; amount: number }[],
  ) {
    this.authoring.setInitialPuddles(puddles);
  }

  pourVehicle(
    sim: Simulation,
    kind: LiquidKind,
    amount: number,
    color?: LiquidColor,
    stream = 'player',
  ) {
    if (sim.mode !== 'car') return;
    const rear = sim.body.world(v(-sim.car.preset.geometry.lengthM / 2 - 0.58, 0));
    const backward = rotate(v(-4, 0), sim.body.angle);
    this.fields.pour(
      kind,
      this.camera.particlePoint(rear),
      this.camera.particleScale(),
      amount,
      this.camera.pixelSpace ? v(backward.x, -backward.y) : backward,
      color,
      stream,
    );
  }

  stepVehicles(
    vehicle: VehicleEntity,
    companions: readonly VehicleEntity[],
    dt: number,
    driven: boolean,
    tirePaintSources:
      | readonly (TirePaintSource | null)[]
      | ((points: readonly Vec2[]) => (TirePaintSource | null)[]),
    fading: boolean,
    emitFire: (mask: FireMask, dt: number) => void,
  ) {
    return stepVehicleLiquids(this.fields, vehicle, companions, dt, driven, tirePaintSources, {
      particlePoint: (point) => this.camera.particlePoint(point),
      particleVelocity: (velocity) =>
        this.camera.pixelSpace
          ? v(velocity.x * this.camera.zoom, -velocity.y * this.camera.zoom)
          : { ...velocity },
      documentPoint: (point) => this.camera.documentPoint(point),
      particleScale: this.camera.particleScale(),
      fading,
      emitFire,
    });
  }

  splatter(
    vehicle: VehicleEntity,
    wheel: number,
    liquidWheel: number,
    point: Vec2,
    direction: Vec2,
    radiusPx: number,
    amount: number,
    energy: number,
  ) {
    const coating = vehicle.tirePaint.coating(wheel);
    if (
      this.fields.splatter(liquidWheel, point, direction, radiusPx, amount, false, energy, coating)
    )
      return true;
    vehicle.tirePaint.splatter(
      wheel,
      point,
      direction,
      radiusPx,
      amount,
      energy,
      this.camera.particleScale(),
    );
    return !!coating;
  }

  igniteAlong(from: Vec2, to: Vec2, radius: number) {
    this.fields.igniteAlong(from, to, radius);
  }

  igniteAtLocal(point: Vec2) {
    this.fields.igniteAt(point);
  }

  pourOilPreview(point: Vec2, dt: number) {
    this.fields.pour('oil', point, this.camera.particleScale(), dt * 6, v());
  }
}
