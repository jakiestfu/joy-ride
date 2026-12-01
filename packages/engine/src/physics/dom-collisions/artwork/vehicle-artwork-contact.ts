import {
  dot,
  magnitude,
  plus,
  times,
  v,
  type Simulation,
  type Vec2,
} from '../../../vehicle/simulation';
import type { Glyph, Rect, TextFragment, TextRun } from '../../artwork/artwork-types';
import { strikeFragment } from '../../artwork/artwork-fragments';
import {
  hitLetter,
  letterCollisionRect,
  letterMayOverlap,
  type LetterMotion,
} from '../../artwork/letter-motion';
import { maskOverlapsRect, type VehicleMask } from '../../vehicle/vehicle-mask';

export type VehicleShape = {
  center: Vec2;
  forward: Vec2;
  side: Vec2;
  halfLength: number;
  halfWidth: number;
};
/** Minimum translation that moves the oriented car out of a document rectangle. */
export function carRectangleOverlap(car: VehicleShape, rect: Rect): Vec2 | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const wallCenter = v(rect.x + rect.width / 2, rect.y + rect.height / 2);
  const delta = v(car.center.x - wallCenter.x, car.center.y - wallCenter.y);
  let smallest = Infinity;
  let correction = v();
  for (const axis of [car.forward, car.side, v(1, 0), v(0, 1)]) {
    const carRadius =
      car.halfLength * Math.abs(dot(axis, car.forward)) +
      car.halfWidth * Math.abs(dot(axis, car.side));
    const wallRadius = (rect.width / 2) * Math.abs(axis.x) + (rect.height / 2) * Math.abs(axis.y);
    const distance = dot(delta, axis);
    const depth = carRadius + wallRadius - Math.abs(distance);
    if (depth <= 0) return null;
    if (depth < smallest) {
      smallest = depth;
      correction = times(axis, depth * (distance < 0 ? -1 : 1));
    }
  }
  return correction;
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Ink can overhang its layout box by part of an em; broadphase tests allow for it. */
const restMargin = 24;
const near = (car: Rect, rect: Rect, margin: number) =>
  car.x < rect.x + rect.width + margin &&
  car.x + car.width > rect.x - margin &&
  car.y < rect.y + rect.height + margin &&
  car.y + car.height > rect.y - margin;

/** Strike destructible and pushable artwork after wall and crush contacts. */
export function strikeVehicleArtwork(
  sim: Simulation,
  scale: number,
  shape: VehicleShape,
  mask: VehicleMask,
  runs: readonly TextRun[],
  fading: boolean,
  isSolid: (run: TextRun) => boolean,
  toughness: (element?: Element) => number,
  restBounds: (run: TextRun) => Rect | undefined = () => undefined,
) {
  const carBounds: Rect = {
    x: shape.center.x - shape.halfLength - shape.halfWidth,
    y: shape.center.y - shape.halfLength - shape.halfWidth,
    width: 2 * (shape.halfLength + shape.halfWidth),
    height: 2 * (shape.halfLength + shape.halfWidth),
  };
  if (fading) return;
  const carSpeed = v(sim.body.velocity.x * scale, -sim.body.velocity.y * scale);
  const strike = (glyph: Glyph, body: LetterMotion, run: TextRun) => {
    // Most letters are far from the car; reject them before building a rotated box.
    if (body.impactCooldown > 0 || !letterMayOverlap(body, carBounds)) return;
    const letterRect = letterCollisionRect(body);
    if (!overlaps(carBounds, letterRect)) return;
    const point = v(letterRect.x + letterRect.width / 2, letterRect.y + letterRect.height / 2);
    const arm = v(point.x - shape.center.x, point.y - shape.center.y);
    const contactSpeed = plus(carSpeed, v(arm.y * sim.body.spin, -arm.x * sim.body.spin));
    const relativeSpeed = magnitude(plus(contactSpeed, times(body.velocity, -1)));
    if (relativeSpeed > scale * 0.7 * toughness(glyph.root)) {
      const broadContact = carRectangleOverlap(shape, letterRect);
      if (broadContact && maskOverlapsRect(mask.alpha, shape, letterRect)) {
        const away = v(point.x - shape.center.x, point.y - shape.center.y);
        const outward = magnitude(away) > 1 ? times(away, 1 / magnitude(away)) : shape.forward;
        if (run.kind === 'destructible')
          strikeFragment(
            glyph,
            body as TextFragment,
            contactSpeed,
            outward,
            (Math.random() - 0.5) * 10,
          );
        else hitLetter(body, contactSpeed, outward, (Math.random() - 0.5) * 10);
      }
    }
  };
  // Bodies at rest stay inside their run's layout and their glyph's ink, so only
  // loose bodies need individual tests away from the car.
  for (const run of runs) {
    if (run.root && isSolid(run) === false) continue;
    const layout = restBounds(run);
    const runNear = !layout || near(carBounds, layout, restMargin);
    for (const glyph of run.glyphs) {
      if (glyph.burnFinished || (run.kind === 'destructible' && glyph.breakable === false))
        continue;
      if (run.kind === 'pushable') {
        if (runNear || glyph.detached) strike(glyph, glyph, run);
        continue;
      }
      const glyphNear = runNear && near(carBounds, glyph.ink, 2);
      for (const body of glyph.fragments ?? [])
        if (!body.destroyed && !body.burnFinished && (glyphNear || body.detached))
          strike(glyph, body, run);
    }
  }
}
