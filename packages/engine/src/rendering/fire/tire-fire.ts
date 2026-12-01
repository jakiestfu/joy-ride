import { magnitude, minus, plus, times, v, type Vec2 } from '../../vehicle/simulation';
import type { FlameStamp } from '../webgl-fluid/solver';

type BurningPoint = { point: Vec2; width: number; age: number; lifetime: number };
export type TireFireState = { points: BurningPoint[]; dispose: () => void };

/** Keeps the page-fixed ignition path; the shared fluid fire renders every flame. */
export class TireFire {
  private points: BurningPoint[] = [];

  get count() {
    return this.points.length;
  }

  get managedBytes() {
    return this.points.length * 40;
  }

  captureState(): TireFireState {
    return {
      points: this.points.map(({ point, ...rest }) => ({ point: { ...point }, ...rest })),
      dispose: () => undefined,
    };
  }

  restoreState(state: TireFireState | null) {
    this.points =
      state?.points.map(({ point, ...rest }) => ({ point: { ...point }, ...rest })) ?? [];
  }

  reset() {
    this.points = [];
  }

  dispose() {
    this.reset();
  }

  ignite(from: Vec2, to: Vec2, width: number, lifetime: number, spacing: number) {
    const delta = minus(to, from);
    const count = Math.max(1, Math.ceil(magnitude(delta) / Math.max(1, spacing)));
    for (let index = 1; index <= count; index++)
      this.points.push({
        point: plus(from, times(delta, index / count)),
        width,
        age: 0,
        lifetime,
      });
    if (this.points.length > 1200) this.points.splice(0, this.points.length - 1200);
  }

  step(dt: number) {
    let kept = 0;
    for (const point of this.points) {
      point.age += dt;
      if (point.age < point.lifetime) this.points[kept++] = point;
    }
    this.points.length = kept;
  }

  /** Reignite the grounded path in the same field as jets and object fire. */
  stamps(): FlameStamp[] {
    return this.points.map(({ point, width, age, lifetime }) => ({
      point,
      radius: Math.max(5, width * 0.8),
      progress: 0.42,
      flow: v(0, -25),
      strength: Math.max(0, 1 - (age / lifetime) ** 2) * 1.85,
      stir: false,
    }));
  }

  emberSource() {
    if (!this.points.length) return null;
    const point = this.points[Math.floor(Math.random() * this.points.length)];
    return {
      point: point.point,
      radius: point.width * 0.42,
      heat: Math.max(0, 1 - (point.age / point.lifetime) ** 2),
    };
  }
}
