import type { Vec2 } from '../../vehicle/simulation';
import type { VehicleEntity } from '../../vehicle/vehicle-entity';
import { drawLiquidTread } from '../fluid/liquid-tread';
import type { TirePaintMark } from './tire-paint';
import { TireMarkTiles } from './tire-mark-tiles';

type TireMarkView = {
  pixelSpace: boolean;
  scroll: Vec2;
  width: number;
  height: number;
  particleScale: number;
  rasterRatio: number;
  zoom: number;
  effectsAlpha: number;
  screen: (point: Vec2) => Vec2;
};

/** Owns completed marks and each vehicle's dry and wet tile caches. */
export class TireMarkLayers {
  private ground = new TireMarkTiles();
  private dry = new Map<string, TireMarkTiles>();
  private wet = new Map<string, TireMarkTiles>();

  seed(marks: readonly TirePaintMark[], particleScale: number) {
    this.ground.seed(marks, particleScale);
  }

  forgetVehicle(id: string) {
    this.dry.delete(id);
    this.wet.delete(id);
  }

  captureState() {
    return {
      ground: this.ground.captureState(),
      dry: [...this.dry].map(([id, tiles]) => [id, tiles.captureState()] as const),
      wet: [...this.wet].map(([id, tiles]) => [id, tiles.captureState()] as const),
    };
  }

  restoreState(state: ReturnType<TireMarkLayers['captureState']>) {
    this.ground.restoreState(state.ground);
    this.dry = new Map(
      state.dry.map(([id, saved]) => {
        const tiles = new TireMarkTiles(false);
        tiles.restoreState(saved);
        return [id, tiles] as const;
      }),
    );
    this.wet = new Map(
      state.wet.map(([id, saved]) => {
        const tiles = new TireMarkTiles(true);
        tiles.restoreState(saved);
        return [id, tiles] as const;
      }),
    );
  }

  get managedBytes() {
    return (
      this.ground.managedBytes(0) +
      [...this.dry.values(), ...this.wet.values()].reduce(
        (sum, tiles) => sum + tiles.managedBytes(0),
        0,
      )
    );
  }

  clear() {
    this.ground.clear();
    this.dry.clear();
    this.wet.clear();
  }

  pruneOutside(bounds: { x: number; y: number; width: number; height: number }) {
    for (const tiles of [...this.dry.values(), ...this.wet.values()]) tiles.pruneOutside(bounds);
  }

  draw(
    ctx: CanvasRenderingContext2D,
    vehicles: readonly VehicleEntity[],
    overPuddle: boolean,
    view: TireMarkView,
  ) {
    const {
      pixelSpace,
      scroll,
      width,
      height,
      particleScale,
      rasterRatio,
      zoom,
      effectsAlpha,
      screen,
    } = view;
    ctx.save();
    ctx.lineCap = 'round';
    if (pixelSpace) {
      if (!overPuddle)
        this.ground.draw(
          ctx,
          [],
          0,
          scroll.x,
          scroll.y,
          width,
          height,
          particleScale,
          rasterRatio,
          effectsAlpha,
        );
      const layers = overPuddle ? this.wet : this.dry;
      for (const vehicle of vehicles) {
        let tiles = layers.get(vehicle.id);
        if (!tiles) {
          tiles = new TireMarkTiles(overPuddle);
          layers.set(vehicle.id, tiles);
        }
        tiles.draw(
          ctx,
          vehicle.tirePaint.marks,
          vehicle.tirePaint.totalMarks,
          scroll.x,
          scroll.y,
          width,
          height,
          particleScale,
          rasterRatio,
          effectsAlpha,
        );
      }
    } else {
      for (const vehicle of vehicles)
        for (const tread of vehicle.tirePaint.marks) {
          if (!!tread.overPuddle !== overPuddle) continue;
          const point = screen(tread.point);
          const from = screen(tread.from);
          if (
            (point.x < -20 || point.x > width + 20 || point.y < -20 || point.y > height + 20) &&
            (from.x < -20 || from.x > width + 20 || from.y < -20 || from.y > height + 20)
          )
            continue;
          drawLiquidTread(
            ctx,
            tread,
            from,
            point,
            tread.widthM * particleScale * zoom * 0.76,
            particleScale * zoom,
            effectsAlpha,
          );
        }
    }
    ctx.restore();
  }
}
