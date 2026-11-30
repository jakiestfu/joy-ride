import { clamp, magnitude, minus, plus, times, v, type Vec2 } from '../vehicle/simulation';

type Curve = {
  from: Vec2;
  control1: Vec2;
  control2: Vec2;
  to: Vec2;
  length: number;
  lengths: number[];
  speed: number;
};

export type IntroSample = {
  point: Vec2;
  tangent: Vec2;
  speedPxPerSecond: number;
};

const unit = (point: Vec2): Vec2 => {
  const length = magnitude(point);
  return length > 1e-6 ? times(point, 1 / length) : v(1, 0);
};

const bezier = (curve: Curve, t: number) => {
  const u = 1 - t;
  return plus(
    plus(times(curve.from, u ** 3), times(curve.control1, 3 * u * u * t)),
    plus(times(curve.control2, 3 * u * t * t), times(curve.to, t ** 3)),
  );
};

const derivative = (curve: Curve, t: number) => {
  const u = 1 - t;
  return plus(
    plus(
      times(minus(curve.control1, curve.from), 3 * u * u),
      times(minus(curve.control2, curve.control1), 6 * u * t),
    ),
    times(minus(curve.to, curve.control2), 3 * t * t),
  );
};

function sample(curve: Curve, distance: number, speed: number): IntroSample {
  const target = clamp(distance, 0, curve.length);
  let low = 0;
  let high = curve.lengths.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (curve.lengths[middle] < target) low = middle;
    else high = middle;
  }
  const width = curve.lengths[high] - curve.lengths[low];
  const fraction = width > 1e-6 ? (target - curve.lengths[low]) / width : 0;
  const t = (low + fraction) / 48;
  return { point: bezier(curve, t), tangent: unit(derivative(curve, t)), speedPxPerSecond: speed };
}

/** Place the opening car just beyond the viewport's upper right corner. */
export function introEntryPoint(
  viewport: { x: number; y: number; width: number; height: number },
  carLengthPx: number,
): Vec2 {
  const gap = Math.max(70, carLengthPx);
  return v(viewport.x + viewport.width + gap, viewport.y - gap);
}

/** Single cubic path used only by the opening entrance. */
export class IntroPath {
  private readonly curve: Curve;
  private progress = 0;
  private done = false;

  constructor(from: Vec2, control1: Vec2, control2: Vec2, to: Vec2) {
    const curve: Curve = { from, control1, control2, to, length: 0, lengths: [0], speed: 440 };
    let previous = from;
    for (let index = 1; index <= 48; index++) {
      const point = bezier(curve, index / 48);
      curve.length += magnitude(minus(point, previous));
      curve.lengths.push(curve.length);
      previous = point;
    }
    this.curve = curve;
  }

  get complete() {
    return this.done;
  }

  guide(position: Vec2, speedPxPerSecond: number, documentScale: number): IntroSample {
    const curve = this.curve;
    if (this.done) return sample(curve, curve.length, 0);
    let nearest = this.progress;
    let nearestError = Infinity;
    for (let index = 0; index <= 48; index++) {
      const distance = curve.lengths[index];
      if (distance + documentScale < this.progress) continue;
      const error = magnitude(minus(position, bezier(curve, index / 48)));
      if (error < nearestError) {
        nearest = distance;
        nearestError = error;
      }
    }
    this.progress = Math.max(this.progress, nearest);
    const remaining = Math.max(0, curve.length - this.progress);
    const finishDistance = magnitude(minus(position, curve.to));
    if (finishDistance < documentScale * 1.2 && speedPxPerSecond < 35) {
      this.done = true;
      return sample(curve, curve.length, 0);
    }
    const lookahead = clamp(speedPxPerSecond * 0.42, documentScale * 2.3, documentScale * 7);
    const target = sample(curve, Math.min(curve.length, this.progress + lookahead), 0);
    const brakingDistance = Math.max(remaining, finishDistance);
    const brakingSpeed = Math.sqrt((2 * 7 * brakingDistance) / documentScale) * documentScale;
    target.speedPxPerSecond = Math.min(curve.speed, brakingSpeed);
    return target;
  }
}
