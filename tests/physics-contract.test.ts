import { expect, test } from 'vitest';
import { validateLevel } from '../packages/engine/src/game/canvas/canvas-level';
import {
  convexContact,
  sweepConvex,
} from '../packages/engine/src/physics/collision/convex-contact';
import {
  advanceLetterAgainstWalls,
  letterCollisionRect,
} from '../packages/engine/src/physics/artwork/letter-motion';

const box = (x: number, y: number, radius: number) => [
  { x: x - radius, y: y - radius },
  { x: x + radius, y: y - radius },
  { x: x + radius, y: y + radius },
  { x: x - radius, y: y + radius },
];

test('all 64 authored polygon vertices participate in contact and projectile queries', () => {
  const vertices = Array.from({ length: 64 }, (_, i) => ({
    x: Math.cos((i * Math.PI) / 32) * 28,
    y: Math.sin((i * Math.PI) / 32) * 28,
  }));
  validateLevel({
    version: 1,
    spawn: { position: { x: 0, y: 0 } },
    objects: [
      { id: 'large-polygon', position: { x: 0, y: 0 }, shape: { type: 'polygon', vertices } },
    ],
  });
  // Opposite sides catch silent truncation to an engine's smaller vertex limit.
  for (const x of [-25, 25]) {
    const car = box(x, 0, 4);
    const hit = convexContact(car, vertices);
    expect(hit).not.toBeNull();
    expect(hit!.normal.x * x).toBeGreaterThan(0);
    const moved = car.map((p) => ({
      x: p.x + hit!.normal.x * (hit!.depth + 0.001),
      y: p.y + hit!.normal.y * (hit!.depth + 0.001),
    }));
    expect(convexContact(moved, vertices)).toBeNull();
    const from = { x: x * 4, y: 0 };
    const fraction = sweepConvex(from, { x: 0, y: 0 }, 0, vertices);
    expect(fraction).not.toBeNull();
    expect(Math.abs(fraction! * 100 - 72)).toBeLessThan(0.01);
  }
});

test('thin-wall casts preserve point contact and initially overlapping projectiles', () => {
  const wall = [
    { x: 30, y: -10 },
    { x: 30.01, y: -10 },
    { x: 30.01, y: 10 },
    { x: 30, y: 10 },
  ];
  const hit = sweepConvex({ x: 0, y: 0 }, { x: 10000, y: 0 }, 0, wall);
  expect(hit).not.toBeNull();
  expect(Math.abs(hit! * 10000 - 30)).toBeLessThan(0.01);
  expect(sweepConvex({ x: 30.005, y: 0 }, { x: 10000, y: 0 }, 0, wall)).toBe(0);
  expect(sweepConvex({ x: 30.005, y: 0 }, { x: 30.005, y: 0 }, 0, wall)).toBe(0);
});

test('a detached letter leaves its containing wall but still hits an unrelated thin wall', () => {
  const glyph = {
    base: { x: 10, y: 20, width: 8, height: 10 },
    ink: { x: 10, y: 20, width: 8, height: 10 },
    offset: { x: 0, y: 0 },
    velocity: { x: 3000, y: 0 },
    angle: 0,
    spin: 0,
    detached: true,
    impactCooldown: 0,
  };
  const parent = { x: 0, y: 0, width: 25, height: 100 };
  const wall = { x: 30, y: 0, width: 2, height: 100 };
  advanceLetterAgainstWalls(glyph, 0.1, [parent, wall]);
  const rect = letterCollisionRect(glyph);
  expect(rect.x).toBeGreaterThan(10);
  expect(rect.x + rect.width).toBeLessThanOrEqual(30.01);
  expect(glyph.velocity.x).toBeLessThan(0);
});
