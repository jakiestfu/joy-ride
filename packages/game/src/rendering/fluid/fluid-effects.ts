import type { Vec2 } from '../../vehicle/simulation';
import type { FluidBody, FluidView, FluidWall, FluidQuality } from './fluid-config';
import { WebGLFluid, type FluidInjection, type WebGLFluidState } from '../webgl-fluid/solver';
import type { SmokeLight } from '../vehicle/vehicle-light-field';

/** WebGL2 smoke. Unsupported contexts leave smoke disabled without a CPU solver. */
export class FluidEffects {
  private gpu: WebGLFluid | null = null;

  constructor(
    width: number,
    height: number,
    private quality: FluidQuality,
  ) {
    try {
      this.gpu = new WebGLFluid(width, height, quality);
    } catch (error) {
      console.error('Joy Ride smoke requires WebGL2', error);
    }
  }

  get running() {
    return !!this.gpu?.running;
  }
  get usesWebGL() {
    return !!this.gpu?.available;
  }
  get managedBytes() {
    return this.usesWebGL ? this.gpu!.managedBytes : 0;
  }
  get resolution() {
    return this.usesWebGL
      ? this.gpu!.resolution
      : { quality: this.quality, cols: 0, rows: 0, engine: 'WebGL2 required' as const };
  }
  captureState(): WebGLFluidState | null {
    return this.usesWebGL ? this.gpu!.captureState() : null;
  }
  restoreState(state: WebGLFluidState | null) {
    if (state && !this.usesWebGL) throw new Error('Smoke GPU context is unavailable');
    if (state) this.gpu!.restoreState(state);
    else this.reset();
  }
  setQuality(quality: FluidQuality) {
    this.quality = quality;
    if (this.usesWebGL) this.gpu!.setQuality(quality);
  }
  resize(width: number, height: number, presentationPixelRatio?: number) {
    if (this.usesWebGL) this.gpu!.resize(width, height, false, presentationPixelRatio);
  }
  reset() {
    if (this.usesWebGL) this.gpu!.reset();
  }
  dispose() {
    this.gpu?.dispose();
    this.gpu = null;
  }
  align(view: FluidView) {
    if (this.usesWebGL) this.gpu!.align(view);
  }
  inject(point: Vec2, amount: number, flow: Vec2, radiusPx: number, swirlPx: number) {
    if (this.usesWebGL) this.gpu!.inject(point, amount, flow, radiusPx, swirlPx);
  }
  injectBatch(sources: readonly FluidInjection[]) {
    if (this.usesWebGL) this.gpu!.injectBatch(sources);
  }
  disturb(point: Vec2, velocity: Vec2, radiusPx: number, dt: number) {
    if (this.usesWebGL) this.gpu!.disturb(point, velocity, radiusPx, dt);
  }
  step(dt: number, body: FluidBody | null, walls: readonly FluidWall[] = []) {
    if (this.usesWebGL) this.gpu!.step(dt, body, walls);
  }
  draw(
    context: CanvasRenderingContext2D,
    view: FluidView,
    lights: readonly SmokeLight[] = [],
    darkBackground = false,
  ) {
    if (this.usesWebGL) this.gpu!.drawTo(context, view, darkBackground, lights);
  }
}
