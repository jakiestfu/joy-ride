import type { Renderer } from '../rendering/renderer';
import type { Vec2, Simulation } from '../vehicle/simulation';
import type { VehiclePreset, FlamethrowerProfile } from '../vehicle/presets';
import { VehicleDamage } from '../physics/vehicle/vehicle-damage';
import { VehicleMasks } from '../physics/vehicle/vehicle-mask';
import type { AttractorField } from '../physics/zones/attractor';
import type { TirePaintSource } from '../rendering/marks/tire-paint';
import type { VehicleEntity } from '../vehicle/vehicle-entity';
import type { GameEvents } from './game-events';
import type { AreaImpact } from '../physics/collision/area-impact';
import type { FireSource } from '../physics/combustion/fire-transfer';

export type SceneRect = { x: number; y: number; width: number; height: number };
export type SceneHit = { point: Vec2 };
export type SceneArcTarget = { key: unknown; point: Vec2; bounds?: SceneRect };
export type CollisionImpact = {
  speedMps: number;
  point: Vec2;
  velocity: Vec2;
  normal: Vec2;
  carNormal: Vec2;
  pixelsPerMeter: number;
  wall?: SceneRect;
  element?: Element;
};
/** Geometry speaks stable scene pixels (X right, Y down). Canvas definitions use
 * metres; their adapter converts once using this fixed scale, independent of camera.
 */
export const worldPixelsPerMeter = 28;
export const worldToScene = (point: Vec2): Vec2 => ({
  x: point.x * worldPixelsPerMeter,
  y: -point.y * worldPixelsPerMeter,
});
export const sceneToWorld = (point: Vec2): Vec2 => ({
  x: point.x / worldPixelsPerMeter,
  y: -point.y / worldPixelsPerMeter,
});

/** The engine consumes geometry and lifecycle hooks, never selectors or DOM nodes. */
export interface SceneGeometry {
  setSourceVehicle?(id: string): void;
  reset?(): void;
  /** Restore one authored object by its stable scene identity. */
  resetObject?(id: string): boolean;
  readonly totalPoints: number;
  readonly managedBytes: number;
  setEvents(events: GameEvents): void;
  prepare(preset: VehiclePreset): void;
  vehicleMask(preset: VehiclePreset, damage?: VehicleDamage): ReturnType<VehicleMasks['forPreset']>;
  wallRects(): readonly SceneRect[];
  beginStep(renderer: Renderer, seconds: number): void;
  stepVehicle(
    sim: Simulation,
    renderer: Renderer,
    containViewport?: boolean,
    damage?: VehicleDamage,
    vehicleId?: string,
    intangible?: boolean,
  ): void;
  endStep(seconds: number, attractor?: AttractorField | null): void;
  forgetVehicle(id: string): void;
  setAutoPaint?(enabled: boolean): void;
  stepElementLiquids?(
    renderer: Renderer,
    vehicles: readonly VehicleEntity[],
    seconds: number,
  ): void;
  tirePaintAt(points: readonly Vec2[]): (TirePaintSource | null)[];
  projectileHit(from: Vec2, to: Vec2, radius: number): SceneHit | null;
  arcTargets?(center: Vec2, radius: number): readonly SceneArcTarget[];
  applyAreaImpact?(point: Vec2, profile: AreaImpact, affected?: Set<unknown>): void;
  bulletImpact(from: Vec2, to: Vec2, radius: number, knownHit?: SceneHit): Vec2 | null;
  rocketImpact(
    from: Vec2,
    to: Vec2,
    radius: number,
    strength?: number,
    knownHit?: SceneHit,
  ): Vec2 | null;
  flameContact(
    from: Vec2,
    to: Vec2,
    radius: number,
    seconds: number,
    profile?: FlamethrowerProfile,
  ): Vec2 | null;
  burningProximity(point: Vec2): number;
  burningFireSources?(): FireSource[];
  hasFireTargets?(): boolean;
  exposeToFire?(sources: readonly FireSource[], seconds: number): void;
  drawGround?(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
  ): void;
  draw(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
  ): void;
  drawDebug?(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    renderer: Renderer,
    damage: VehicleDamage,
  ): void;
  /** Roofs/canopies drawn over vehicles and world effects, below HUD overlays. */
  drawForeground?(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
  ): void;
  drawHealthBars?(
    ctx: CanvasRenderingContext2D,
    scroll: Vec2,
    viewport: { width: number; height: number },
    player?: VehicleEntity,
    renderer?: Renderer,
    otherVehicles?: readonly VehicleEntity[],
  ): void;
  captureState(): unknown;
  restoreState(state: unknown): void;
  destroy(): void;
}
/** Useful for a vehicle-only host. No document observer, selectors, or page objects. */
export class EmptySceneGeometry implements SceneGeometry {
  protected masks = new VehicleMasks();
  protected events?: GameEvents;
  get totalPoints(): number {
    return 0;
  }
  get managedBytes() {
    return 0;
  }
  setEvents(events: GameEvents) {
    this.events = events;
  }
  prepare(preset: VehiclePreset) {
    this.masks.forPreset(preset);
  }
  vehicleMask(preset: VehiclePreset, damage?: VehicleDamage) {
    const mask = this.masks.forPreset(preset);
    return damage ? damage.maskFor(mask) : mask;
  }
  wallRects(): readonly SceneRect[] {
    return [];
  }
  beginStep(_renderer: Renderer, _seconds: number) {}
  stepVehicle(
    _sim: Simulation,
    _renderer: Renderer,
    _containViewport = false,
    _damage?: VehicleDamage,
    _vehicleId?: string,
    _intangible = false,
  ) {}
  endStep(_seconds: number, _attractor?: AttractorField | null) {}
  forgetVehicle(_id: string) {}
  tirePaintAt(points: readonly Vec2[]): (TirePaintSource | null)[] {
    return points.map(() => null);
  }
  projectileHit(_from: Vec2, _to: Vec2, _radius: number): SceneHit | null {
    return null;
  }
  arcTargets(_center: Vec2, _radius: number): readonly SceneArcTarget[] {
    return [];
  }
  applyAreaImpact(_point: Vec2, _profile: AreaImpact, _affected?: Set<unknown>) {}
  bulletImpact(from: Vec2, to: Vec2, radius: number, _knownHit?: SceneHit): Vec2 | null {
    return this.projectileHit(from, to, radius)?.point ?? null;
  }
  rocketImpact(
    from: Vec2,
    to: Vec2,
    radius: number,
    _strength = 1,
    _knownHit?: SceneHit,
  ): Vec2 | null {
    return this.projectileHit(from, to, radius)?.point ?? null;
  }
  flameContact(
    from: Vec2,
    to: Vec2,
    radius: number,
    _seconds: number,
    _profile?: FlamethrowerProfile,
  ): Vec2 | null {
    return this.projectileHit(from, to, radius)?.point ?? null;
  }
  burningProximity(_point: Vec2) {
    return 0;
  }
  draw(
    _ctx: CanvasRenderingContext2D,
    _scroll: Vec2,
    _viewport: { width: number; height: number },
  ) {}
  captureState(): unknown {
    return null;
  }
  restoreState(_state: unknown) {}
  destroy() {}
}
