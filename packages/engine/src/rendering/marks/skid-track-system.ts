import {
  clamp,
  magnitude,
  minus,
  plus,
  v,
  type Simulation,
  type Vec2,
} from '../../vehicle/simulation';
import { cloneState } from '../../state/clone-state';
import { recordDriveTiming } from '../performance';
import { addContactTreads, addSkidTreads, drawSkidPath } from './skid-path-painter';
import { skidStyles } from './skid-style';
import { SkidTiles, type SkidPath } from './skid-tiles';

type Tire = Simulation['car']['tires'][number];
type View = {
  pixelSpace: boolean;
  zoom: number;
  width: number;
  height: number;
  screen: (point: Vec2) => Vec2;
};
export type SkidStepContext = {
  pixelSpace: boolean;
  scale: number;
  dark: boolean;
  project: (world: Vec2) => Vec2;
  roadAt: (tire: Tire, point: Vec2) => boolean;
  view: View;
};
export type SkidDrawContext = {
  pixelSpace: boolean;
  scroll: Vec2;
  width: number;
  height: number;
  ratio: number;
  dark: boolean;
  alpha: number;
  visible: { left: number; right: number; bottom: number; top: number };
  view: View;
};

/** Owns live tire tracks, rasterized history, and the timing that joins consecutive marks. */
export class SkidTrackSystem {
  private clock = 0;
  private time = 0;
  private presetId: string | null = null;
  private previous = new Map<number, { path: SkidPath; time: number }>();
  private paths: SkidPath[] = [];
  private tiles = new SkidTiles();
  private revealAlpha = 1;
  private pendingReveal = new Set<SkidPath>();

  captureState() {
    const live = cloneState({ previous: this.previous, paths: this.paths });
    return {
      clock: this.clock,
      time: this.time,
      presetId: this.presetId,
      previous: live.previous,
      paths: live.paths,
      revealAlpha: this.revealAlpha,
      pendingRevealIndices: this.paths.flatMap((path, index) =>
        this.pendingReveal.has(path) ? [index] : [],
      ),
      tiles: this.tiles.captureState(),
    };
  }

  restoreState(state: ReturnType<SkidTrackSystem['captureState']>, view: View, dark: boolean) {
    this.clock = state.clock;
    this.time = state.time;
    this.presetId = state.presetId;
    const live = cloneState({ previous: state.previous, paths: state.paths });
    this.previous = live.previous;
    this.paths = live.paths;
    this.revealAlpha = state.revealAlpha;
    this.pendingReveal = new Set(state.pendingRevealIndices.map((index) => this.paths[index]));
    const style = skidStyles[dark ? 'dark' : 'light'];
    this.tiles.restoreState(state.tiles, (context, path) =>
      drawSkidPath(context, path, false, style, 1, view),
    );
  }

  get managedBytes() {
    return (
      this.paths.reduce(
        (bytes, path) => bytes + 96 + path.points.length * 24 + path.stamps.length * 64,
        0,
      ) + this.tiles.managedBytes
    );
  }

  clear() {
    this.clock = 0;
    this.time = 0;
    this.presetId = null;
    this.previous.clear();
    this.paths = [];
    this.revealAlpha = 1;
    this.pendingReveal.clear();
    this.tiles.clear();
  }

  beginReveal(view: View, dark: boolean) {
    this.setRevealAlpha(1, view, dark);
    this.stop(view, dark);
    this.revealAlpha = 0;
  }

  setRevealAlpha(alpha: number, view: View, dark: boolean) {
    const next = clamp(alpha, 0, 1);
    if (next === this.revealAlpha && this.pendingReveal.size === 0) return;
    this.revealAlpha = next;
    if (this.revealAlpha < 1) return;
    for (const path of this.pendingReveal) this.rasterize(path, view, dark);
    this.pendingReveal.clear();
  }

  fade() {
    this.previous.clear();
  }

  stop(view: View, dark: boolean, resetClock = false) {
    for (const { path } of this.previous.values()) this.finish(path, view, dark);
    this.previous.clear();
    if (resetClock) this.clock = 0;
  }

  pruneOutside(bounds: { x: number; y: number; width: number; height: number }) {
    this.tiles.pruneOutside(bounds);
  }

  step(
    dt: number,
    sim: Simulation,
    boostActive: boolean,
    coating: (index: number) => boolean,
    context: SkidStepContext,
  ) {
    this.time += dt;
    this.clock += dt;
    if (this.clock < 1 / 30) return;
    this.clock %= 1 / 30;
    if (this.presetId !== sim.car.preset.id) {
      this.stop(context.view, context.dark);
      this.presetId = sim.car.preset.id;
    }
    sim.car.tires.forEach((tire, index) => {
      const previous = this.previous.get(index);
      if (coating(index)) {
        if (previous) this.finish(previous.path, context.view, context.dark);
        this.previous.delete(index);
        return;
      }
      const point = context.project(sim.body.world(tire.local));
      const boostMark = boostActive && !tire.front;
      if (!tire.skidding && !boostMark) {
        if (previous) this.finish(previous.path, context.view, context.dark);
        this.previous.delete(index);
        return;
      }
      const tail = context.project(
        sim.body.world(plus(tire.local, v(-sim.car.preset.geometry.tireLengthM * 0.8))),
      );
      const road = !context.dark && context.roadAt(tire, point);
      const path =
        previous &&
        previous.path.road === road &&
        this.time - previous.time < 0.18 &&
        previous.path.stamps.length < (context.pixelSpace ? 64 : 320)
          ? previous.path
          : {
              road,
              points: tire.spinning
                ? [tail, point]
                : context.pixelSpace && previous && previous.path.stamps.length >= 64
                  ? [previous.path.points[previous.path.points.length - 1], point]
                  : [point],
              stamps: [],
              contactStamps: 0,
              nextStamp: 0,
              widthM: sim.car.preset.geometry.tireWidthM,
              widthPx: sim.car.preset.geometry.tireWidthM * context.scale,
              opacity: tire.spinning
                ? 1
                : boostMark
                  ? 0.72
                  : clamp(0.25 + tire.slip * 0.55 + tire.heat * 0.2, 0.3, 1),
              bounds: {
                left: Math.min(tail.x, point.x),
                right: Math.max(tail.x, point.x),
                bottom: Math.min(tail.y, point.y),
                top: Math.max(tail.y, point.y),
              },
            };
      if (path !== previous?.path) {
        if (previous) this.finish(previous.path, context.view, context.dark);
        this.paths.push(path);
        if (tire.spinning) addSkidTreads(path, tail, point, 1);
        else if (path.points.length > 1)
          addSkidTreads(path, path.points[0], point, boostMark ? 0.72 : tire.slip);
      } else {
        const last = path.points[path.points.length - 1];
        const distance = magnitude(minus(point, last));
        if (distance > (context.pixelSpace ? 0.05 : 0.001)) {
          addSkidTreads(path, last, point, tire.spinning ? 1 : boostMark ? 0.72 : tire.slip);
          path.points.push(point);
          path.bounds.left = Math.min(path.bounds.left, point.x);
          path.bounds.right = Math.max(path.bounds.right, point.x);
          path.bounds.bottom = Math.min(path.bounds.bottom, point.y);
          path.bounds.top = Math.max(path.bounds.top, point.y);
        } else if (tire.spinning) {
          const direction = v(
            Math.cos(sim.body.angle),
            context.pixelSpace ? -Math.sin(sim.body.angle) : Math.sin(sim.body.angle),
          );
          addContactTreads(path, point, direction);
        }
      }
      this.previous.set(index, { path, time: this.time });
    });
  }

  private finish(path: SkidPath, view: View, dark: boolean) {
    if (this.revealAlpha < 1) {
      this.pendingReveal.add(path);
      return;
    }
    this.rasterize(path, view, dark);
  }

  private rasterize(path: SkidPath, view: View, dark: boolean) {
    if (!view.pixelSpace) return;
    const style = skidStyles[dark ? 'dark' : 'light'];
    this.tiles.add(path, (context, completed) =>
      drawSkidPath(context, completed, false, style, 1, view),
    );
    const index = this.paths.indexOf(path);
    if (index >= 0) this.paths.splice(index, 1);
  }

  draw(canvas: CanvasRenderingContext2D, context: SkidDrawContext) {
    const { pixelSpace, scroll, width, height, ratio, dark, alpha, visible, view } = context;
    const style = skidStyles[dark ? 'dark' : 'light'];
    const tilesStarted = performance.now();
    if (pixelSpace)
      this.tiles.draw(
        canvas,
        scroll.x,
        scroll.y,
        width,
        height,
        ratio,
        dark ? 'dark' : 'light',
        alpha,
        (target, path) => drawSkidPath(target, path, false, style, 1, view),
      );
    recordDriveTiming('skidTiles.draw', tilesStarted);
    const activeStarted = performance.now();
    for (const mark of this.paths) {
      const pad = (pixelSpace ? mark.widthPx : mark.widthM * view.zoom) * 2;
      if (
        mark.bounds.right < visible.left - pad ||
        mark.bounds.left > visible.right + pad ||
        mark.bounds.top < visible.bottom - pad ||
        mark.bounds.bottom > visible.top + pad
      )
        continue;
      drawSkidPath(canvas, mark, true, style, alpha * this.revealAlpha, view);
    }
    recordDriveTiming('activeSkids.draw', activeStarted);
  }
}
