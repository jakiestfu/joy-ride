import { magnitude, minus, plus, times, v, type Vec2 } from '../../vehicle/simulation';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import type { VehicleMask } from '../../physics/vehicle/vehicle-mask';
import type { FluidBody, FluidQuality, FluidView, FluidWall } from './fluid-config';
import { FluidEffects } from './fluid-effects';
import { ghostFluidConfig, ghostShapePoints, ghostWallCoverage } from './ghost-fluid';
import type { RenderCamera } from '../scene/render-camera';
import { WebGLFluid, type SmokeSilhouette } from '../webgl-fluid/solver';

export type SmokeSource = {
  point: Vec2;
  amount: number;
  flow: Vec2;
  radiusPx: number;
  swirlPx: number;
};

/** Owns the smoke and ghost fluid fields, their sources, clocks, and GPU resources. */
export class VolumetricEffects {
  private readonly smoke: FluidEffects;
  private sources: SmokeSource[] = [];
  private smokeClock = 0;
  private ghost: WebGLFluid | null = null;
  private ghostAttempted = false;
  private ghostClock = 0;
  private ghostWallCoverage = new Map<string, number>();
  private ghostEmergence = new Map<string, number>();

  constructor(
    private readonly camera: RenderCamera,
    private quality: FluidQuality,
  ) {
    this.smoke = new FluidEffects(1, 1, quality);
  }

  get smokeResolution() {
    return this.smoke.resolution;
  }

  get smokeBytes() {
    return this.sources.length * 64 + this.smoke.managedBytes;
  }

  get ghostBytes() {
    return this.ghost?.managedBytes ?? 0;
  }

  get ghostAvailable() {
    return this.ghost?.available ?? false;
  }

  get running() {
    return this.smoke.running || !!this.ghost?.running;
  }

  setQuality(quality: FluidQuality) {
    this.quality = quality;
    this.smoke.setQuality(quality);
    this.ghost?.setQuality(quality);
  }

  resize(pixelRatio?: number) {
    this.smoke.resize(
      this.camera.width + 2 * this.camera.smokeMargin,
      this.camera.height + 2 * this.camera.smokeMargin,
      pixelRatio,
    );
    this.ghost?.resize(this.camera.width, this.camera.height, false, pixelRatio);
  }

  emitSmoke(source: SmokeSource) {
    this.sources.push(source);
  }

  clearSmokeSources() {
    this.sources = [];
  }

  private particleScreen(point: Vec2) {
    return this.camera.pixelSpace
      ? minus(point, this.camera.sceneScroll())
      : this.camera.screen(point);
  }

  stepSmoke(dt: number, body: FluidBody | null, walls: readonly FluidWall[], view: FluidView) {
    if (!this.smoke.usesWebGL) {
      this.sources = [];
      return;
    }
    this.smokeClock += dt;
    const rate = this.quality === 'high' ? 45 : this.quality === 'medium' ? 30 : 24;
    const interval = 1 / rate;
    if (this.smokeClock < interval) return;
    const elapsed = Math.min(0.1, this.smokeClock);
    this.smokeClock = Math.max(0, this.smokeClock - interval);
    this.smoke.align(view);
    this.smoke.injectBatch(
      this.sources.map((source) => ({
        ...source,
        point: plus(
          this.particleScreen(source.point),
          v(this.camera.smokeMargin, this.camera.smokeMargin),
        ),
      })),
    );
    this.sources = [];
    const scroll = this.camera.sceneScroll();
    const fluidWalls = this.camera.pixelSpace
      ? walls.map((rect) => ({
          x: rect.x - scroll.x + this.camera.smokeMargin,
          y: rect.y - scroll.y + this.camera.smokeMargin,
          width: rect.width,
          height: rect.height,
        }))
      : [];
    this.smoke.step(elapsed, body, fluidWalls);
  }

  drawSmoke(
    context: CanvasRenderingContext2D,
    view: FluidView,
    lights: Parameters<FluidEffects['draw']>[2],
    dark: boolean,
  ) {
    this.smoke.draw(context, view, lights, dark);
  }

  private prepareGhost(): WebGLFluid | null {
    if (!this.ghostAttempted) {
      this.ghostAttempted = true;
      try {
        this.ghost = new WebGLFluid(
          this.camera.width,
          this.camera.height,
          this.quality,
          ghostFluidConfig.lightColor,
          ghostFluidConfig.vorticity,
          false,
          false,
          true,
        );
      } catch (error) {
        console.error('Joy Ride ghost mode requires WebGL2', error);
      }
    }
    return this.ghost?.available ? this.ghost : null;
  }

  /** Ghosts share one field and emit their painted silhouette into nearby air. */
  stepGhost(
    dt: number,
    vehicles: readonly VehicleEntity[],
    walls: readonly FluidWall[],
    maskFor: ((vehicle: VehicleEntity) => VehicleMask) | undefined,
    view: FluidView,
    carVisualOffset: (vehicle: VehicleEntity) => Vec2,
    silhouetteFor?: (vehicle: VehicleEntity) => SmokeSilhouette | undefined,
  ) {
    const ghosts = vehicles.filter((vehicle) => vehicle.isGhost);
    if (!ghosts.length) {
      this.ghostWallCoverage.clear();
      this.ghostEmergence.clear();
    } else {
      const ghostIds = new Set(ghosts.map((vehicle) => vehicle.id));
      for (const id of this.ghostWallCoverage.keys())
        if (!ghostIds.has(id)) this.ghostWallCoverage.delete(id);
      for (const id of this.ghostEmergence.keys())
        if (!ghostIds.has(id)) this.ghostEmergence.delete(id);
    }
    const fluid = ghosts.length ? this.prepareGhost() : this.ghost;
    if (!fluid?.available || (!ghosts.length && fluid.managedBytes === 0)) return;
    this.ghostClock += dt;
    const interval = 1 / (this.quality === 'high' ? 45 : this.quality === 'medium' ? 30 : 24);
    if (this.ghostClock < interval) return;
    const elapsed = Math.min(0.1, this.ghostClock);
    this.ghostClock = Math.max(0, this.ghostClock - interval);
    fluid.align(view);
    const scroll = this.camera.sceneScroll();
    const fluidWalls = this.camera.pixelSpace
      ? walls.map((wall) => ({
          x: wall.x - scroll.x,
          y: wall.y - scroll.y,
          width: wall.width,
          height: wall.height,
        }))
      : [];
    let ghostBody: FluidBody | null = null;
    if (maskFor && ghosts.length) {
      const style = ghostFluidConfig;
      const sources: SmokeSource[] = [];
      for (const vehicle of ghosts) {
        const { sim } = vehicle;
        const mask = maskFor(vehicle);
        const center = plus(
          this.camera.screen(sim.body.position),
          vehicle === vehicles[0] ? carVisualOffset(vehicle) : v(),
        );
        const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
        const side = v(-forward.y, forward.x);
        const halfLength = (mask.lengthM * this.camera.zoom) / 2;
        const halfWidth = (mask.widthM * this.camera.zoom) / 2;
        const wallCoverage = ghostWallCoverage(center, forward, halfLength, halfWidth, fluidWalls);
        const priorCoverage = this.ghostWallCoverage.get(vehicle.id) ?? 0;
        const coverage =
          priorCoverage + (wallCoverage - priorCoverage) * (1 - Math.exp(-elapsed * 12));
        this.ghostWallCoverage.set(vehicle.id, coverage);
        const emergence = Math.max(
          0,
          (this.ghostEmergence.get(vehicle.id) ?? 0) -
            elapsed / ghostFluidConfig.emergenceFadeSeconds,
          (priorCoverage - wallCoverage) * 1.8,
        );
        this.ghostEmergence.set(vehicle.id, emergence);
        const vehicleMotion = v(
          sim.body.velocity.x * this.camera.zoom,
          -sim.body.velocity.y * this.camera.zoom,
        );
        const motion = times(
          vehicleMotion,
          Math.min(
            1,
            ghostFluidConfig.maxMotionSpeedPxPerSecond / Math.max(1, magnitude(vehicleMotion)),
          ),
        );
        const speed = magnitude(motion);
        const wake = Math.min(1, speed / ghostFluidConfig.wakeSpeedPxPerSecond);
        const forwardMotion = motion.x * forward.x + motion.y * forward.y;
        const radiusPx = Math.max(3, Math.min(14, halfWidth * style.radiusFactor));
        if (!ghostBody)
          ghostBody = {
            center,
            forward,
            halfLength: halfLength * 0.94,
            halfWidth: halfWidth * 0.78,
            velocity: motion,
            spin: -sim.body.spin,
            influence: style.bodyInfluence,
          };
        fluid.injectSilhouette(
          mask.alpha,
          {
            center,
            forward,
            halfLength,
            halfWidth,
            velocity: motion,
            spin: -sim.body.spin,
          },
          elapsed * style.emissionPerSecond * 3,
          this.camera.timeSeconds,
          silhouetteFor?.(vehicle),
        );
        const points = ghostShapePoints(mask.alpha, this.quality);
        const sourceWeight = ghostShapePoints(mask.alpha, 'low').length / points.length;
        for (const point of points) {
          const trailingEdge = Math.max(0, forwardMotion >= 0 ? -point.x : point.x);
          sources.push({
            point: plus(
              center,
              plus(times(forward, point.x * halfLength), times(side, point.y * halfWidth)),
            ),
            amount:
              elapsed *
              style.emissionPerSecond *
              ghostFluidConfig.emissionFactor *
              sourceWeight *
              (1 + wake * trailingEdge * ghostFluidConfig.wakeEmissionFactor) *
              (1 +
                coverage * ghostFluidConfig.wallSmokeFactor +
                emergence * ghostFluidConfig.emergenceSmokeFactor),
            flow: plus(
              times(motion, 0.18 - wake * trailingEdge * ghostFluidConfig.wakeFlowFactor),
              plus(
                times(side, point.y * style.driftPixelsPerSecond),
                times(forward, -style.driftPixelsPerSecond * 0.65),
              ),
            ),
            radiusPx,
            swirlPx: style.driftPixelsPerSecond * (point.y < 0 ? -1 : 1),
          });
        }
        if (emergence > 0.05) {
          const trailingSign = forwardMotion >= 0 ? -1 : 1;
          const rear = plus(center, times(forward, halfLength * trailingSign * 0.72));
          for (const sideSign of [-1, 1])
            sources.push({
              point: plus(rear, times(side, sideSign * halfWidth * 0.45)),
              amount:
                elapsed *
                style.emissionPerSecond *
                ghostFluidConfig.emissionFactor *
                emergence *
                1.35,
              flow: plus(
                times(forward, trailingSign * style.driftPixelsPerSecond * 2),
                times(side, sideSign * style.driftPixelsPerSecond * 0.7),
              ),
              radiusPx: radiusPx * 1.55,
              swirlPx: sideSign * style.driftPixelsPerSecond,
            });
        }
      }
      fluid.injectBatch(sources);
    }
    fluid.step(elapsed, ghostBody, fluidWalls);
  }

  drawGhost(
    context: CanvasRenderingContext2D,
    view: FluidView,
    dark: boolean,
    lights: Parameters<WebGLFluid['drawTo']>[3] = [],
  ) {
    if (!this.ghost?.available) return;
    this.ghost.setTint(dark ? ghostFluidConfig.darkColor : ghostFluidConfig.lightColor);
    this.ghost.drawTo(context, view, dark, lights);
  }

  captureState() {
    const smoke = this.smoke.captureState();
    try {
      const ghost = this.ghost?.captureState() ?? null;
      return {
        smoke,
        ghost,
        sources: this.sources.map((source) => ({
          ...source,
          point: { ...source.point },
          flow: { ...source.flow },
        })),
        smokeClock: this.smokeClock,
        ghostAttempted: this.ghostAttempted,
        ghostClock: this.ghostClock,
        ghostWallCoverage: new Map(this.ghostWallCoverage),
        ghostEmergence: new Map(this.ghostEmergence),
        dispose: () => {
          smoke?.dispose();
          ghost?.dispose();
        },
      };
    } catch (error) {
      smoke?.dispose();
      throw error;
    }
  }

  restoreState(state: ReturnType<VolumetricEffects['captureState']>) {
    this.reset();
    this.smoke.restoreState(state.smoke);
    if (state.ghost) {
      if (!this.ghost) this.ghostAttempted = false;
      const ghost = this.ghost ?? this.prepareGhost();
      if (!ghost) throw new Error('Ghost GPU context is unavailable');
      ghost.restoreState(state.ghost);
      this.ghostAttempted = state.ghostAttempted;
    } else {
      this.ghost?.dispose();
      this.ghost = null;
      this.ghostAttempted = false;
    }
    this.sources = state.sources.map((source) => ({
      ...source,
      point: { ...source.point },
      flow: { ...source.flow },
    }));
    this.smokeClock = state.smokeClock;
    this.ghostClock = state.ghostClock;
    this.ghostWallCoverage = new Map(state.ghostWallCoverage);
    this.ghostEmergence = new Map(state.ghostEmergence);
  }

  reset() {
    this.smoke.reset();
    this.ghost?.reset();
    this.sources = [];
    this.smokeClock = 0;
    this.ghostClock = 0;
    this.ghostWallCoverage.clear();
    this.ghostEmergence.clear();
  }

  dispose() {
    this.smoke.dispose();
    this.ghost?.dispose();
  }
}
