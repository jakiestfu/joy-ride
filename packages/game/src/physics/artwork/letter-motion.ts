import { magnitude, plus, times, type Vec2 } from '../../vehicle/simulation';

export type LetterRect = { x: number; y: number; width: number; height: number };
export type LetterMotion = {
  base: LetterRect;
  ink: LetterRect;
  offset: Vec2;
  velocity: Vec2;
  angle: number;
  spin: number;
  detached: boolean;
  impactCooldown: number;
  /** True only while a held attractor is currently applying force. */
  attractorInfluenced?: boolean;
};

/** The collision box follows the same center, translation, and rotation as canvas text. */
export function letterCollisionRect(glyph: LetterMotion): LetterRect {
  if (!glyph.detached) return glyph.ink;
  // Bounds of the ink rectangle rotated about the base center: the rotated ink center
  // plus the rotated half extents. Equal to the min/max of the four rotated corners.
  const cosine = Math.cos(glyph.angle);
  const sine = Math.sin(glyph.angle);
  const halfWidth = glyph.ink.width / 2;
  const halfHeight = glyph.ink.height / 2;
  const dx = glyph.ink.x + halfWidth - glyph.base.x - glyph.base.width / 2;
  const dy = glyph.ink.y + halfHeight - glyph.base.y - glyph.base.height / 2;
  const x = glyph.base.x + glyph.base.width / 2 + glyph.offset.x + dx * cosine - dy * sine;
  const y = glyph.base.y + glyph.base.height / 2 + glyph.offset.y + dx * sine + dy * cosine;
  const reachX = Math.abs(cosine) * halfWidth + Math.abs(sine) * halfHeight;
  const reachY = Math.abs(sine) * halfWidth + Math.abs(cosine) * halfHeight;
  return { x: x - reachX, y: y - reachY, width: 2 * reachX, height: 2 * reachY };
}

/** Conservative, allocation-free test against `letterCollisionRect`: a rotated
 * glyph stays inside the circle swept by its ink corners around the base center. */
export function letterMayOverlap(glyph: LetterMotion, rect: LetterRect): boolean {
  const { ink } = glyph;
  if (!glyph.detached)
    return (
      ink.x < rect.x + rect.width &&
      ink.x + ink.width > rect.x &&
      ink.y < rect.y + rect.height &&
      ink.y + ink.height > rect.y
    );
  const centerX = glyph.base.x + glyph.base.width / 2;
  const centerY = glyph.base.y + glyph.base.height / 2;
  const reachX = Math.max(Math.abs(ink.x - centerX), Math.abs(ink.x + ink.width - centerX));
  const reachY = Math.max(Math.abs(ink.y - centerY), Math.abs(ink.y + ink.height - centerY));
  const radius = Math.sqrt(reachX * reachX + reachY * reachY);
  const x = centerX + glyph.offset.x;
  const y = centerY + glyph.offset.y;
  return (
    x - radius < rect.x + rect.width &&
    x + radius > rect.x &&
    y - radius < rect.y + rect.height &&
    y + radius > rect.y
  );
}

export function hitLetter(glyph: LetterMotion, carVelocity: Vec2, outward: Vec2, spin: number) {
  const relativeVelocity = plus(carVelocity, times(glyph.velocity, -1));
  glyph.detached = true;
  glyph.velocity = plus(
    times(glyph.velocity, 0.35),
    plus(
      times(relativeVelocity, 0.55),
      times(outward, 80 + Math.min(220, magnitude(relativeVelocity) * 0.3)),
    ),
  );
  glyph.spin = glyph.spin * 0.3 + spin;
  glyph.offset = plus(glyph.offset, times(outward, 2));
  glyph.impactCooldown = 0.12;
}

export function advanceLetter(glyph: LetterMotion, dt: number) {
  glyph.impactCooldown = Math.max(0, glyph.impactCooldown - dt);
  if (!glyph.detached) return;
  glyph.velocity = times(glyph.velocity, Math.exp(-(glyph.attractorInfluenced ? 0.35 : 1.6) * dt));
  glyph.offset = plus(glyph.offset, times(glyph.velocity, dt));
  glyph.angle += glyph.spin * dt;
  glyph.spin *= Math.exp(-1.25 * dt);
}

function overlaps(a: LetterRect, b: LetterRect) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

type WallHit = { time: number; normal: Vec2 };

/** Sweep the moving glyph's bounds so a fast letter cannot skip a thin wall. */
function sweepWall(before: LetterRect, after: LetterRect, wall: LetterRect): WallHit | null {
  let entry = -Infinity;
  let exit = Infinity;
  let normal = { x: 0, y: 0 };
  for (const axis of ['x', 'y'] as const) {
    const wallMin = wall[axis];
    const wallMax = wallMin + (axis === 'x' ? wall.width : wall.height);
    const startMin = before[axis];
    const endMin = after[axis];
    const startMax = startMin + (axis === 'x' ? before.width : before.height);
    const endMax = endMin + (axis === 'x' ? after.width : after.height);
    // Each glyph edge moves linearly between its old and new bounds. Clip the
    // interval where both edges overlap the wall on this axis.
    for (const [distance, slope, sign] of [
      [startMax - wallMin, endMax - startMax, -1],
      [wallMax - startMin, startMin - endMin, 1],
    ]) {
      if (Math.abs(slope) < 1e-8) {
        if (distance < 0) return null;
        continue;
      }
      const time = -distance / slope;
      if (slope > 0 && time > entry) {
        entry = time;
        normal = axis === 'x' ? { x: sign, y: 0 } : { x: 0, y: sign };
      } else if (slope < 0) {
        exit = Math.min(exit, time);
      }
    }
    if (entry > exit) return null;
  }
  return entry >= 0 &&
    entry <= 1 &&
    entry <= exit &&
    exit >= 0 &&
    (normal.x !== 0 || normal.y !== 0)
    ? { time: entry, normal }
    : null;
}

function separateFromWall(glyph: LetterMotion, wall: LetterRect): Vec2 | null {
  const rect = letterCollisionRect(glyph);
  if (!overlaps(rect, wall)) return null;
  const moves = [
    { amount: wall.x - rect.x - rect.width - 0.1, normal: { x: -1, y: 0 } },
    { amount: wall.x + wall.width - rect.x + 0.1, normal: { x: 1, y: 0 } },
    { amount: wall.y - rect.y - rect.height - 0.1, normal: { x: 0, y: -1 } },
    { amount: wall.y + wall.height - rect.y + 0.1, normal: { x: 0, y: 1 } },
  ];
  const move = moves.reduce((best, candidate) =>
    Math.abs(candidate.amount) < Math.abs(best.amount) ? candidate : best,
  );
  if (move.normal.x) glyph.offset.x += move.amount;
  else glyph.offset.y += move.amount;
  return move.normal;
}

function bounceLetter(glyph: LetterMotion, normal: Vec2) {
  const approach = glyph.velocity.x * normal.x + glyph.velocity.y * normal.y;
  if (approach >= 0) return;
  // A little rebound, with tangential motion retained so letters slide along edges.
  glyph.velocity = plus(times(glyph.velocity, 0.82), times(normal, -approach * (0.82 + 0.28)));
  glyph.spin *= -0.45;
}

/** Advance a detached character against the same document-space walls as the car. */
export function advanceLetterAgainstWalls(
  glyph: LetterMotion,
  dt: number,
  walls: readonly LetterRect[],
) {
  if (glyph.detached) {
    // A newly struck character can begin partly inside a wall.
    for (const wall of walls) {
      if (overlaps(glyph.ink, wall)) continue;
      const normal = separateFromWall(glyph, wall);
      if (normal) bounceLetter(glyph, normal);
    }
  }
  if (!glyph.detached || walls.length === 0) {
    advanceLetter(glyph, dt);
    return;
  }
  const before = letterCollisionRect(glyph);
  advanceLetter(glyph, dt);
  const after = letterCollisionRect(glyph);
  let earliest: (WallHit & { wall: LetterRect }) | null = null;
  for (const wall of walls) {
    // Text drawn inside a selected wall begins there; that wall is not an obstacle
    // for its own letters, while every other selected wall still is.
    if (overlaps(glyph.ink, wall)) continue;
    const hit = sweepWall(before, after, wall);
    if (hit && (!earliest || hit.time < earliest.time)) earliest = { ...hit, wall };
  }
  if (earliest) {
    const traveled = 1 - earliest.time;
    glyph.offset.x -= (after.x + after.width / 2 - before.x - before.width / 2) * traveled;
    glyph.offset.y -= (after.y + after.height / 2 - before.y - before.height / 2) * traveled;
    separateFromWall(glyph, earliest.wall);
    bounceLetter(glyph, earliest.normal);
  }
  // Rotation, wall movement, or a glyph spawned at an edge can leave it intersecting.
  for (let pass = 0; pass < 3; pass++) {
    let corrected = false;
    for (const wall of walls) {
      if (overlaps(glyph.ink, wall)) continue;
      const normal = separateFromWall(glyph, wall);
      if (!normal) continue;
      bounceLetter(glyph, normal);
      corrected = true;
    }
    if (!corrected) break;
  }
}
