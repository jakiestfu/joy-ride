import { expect, test } from 'vitest';
import { VehiclePickupEffect } from '../packages/engine/src/vehicle/pickup-effect';
import { pickupParticleOrigins } from '../packages/engine/src/rendering/vehicle/pickup-particles';

const body = { lengthM: 4.5, widthM: 2 };
function pulse() {
  const effect = new VehiclePickupEffect(() => 0.37);
  effect.trigger({ color: '#a13dc8', origin: { x: 0.45, y: 0.12 }, angle: Math.PI, velocity: 22 });
  return effect.captureState()[0];
}

test('painted bodywork emits throughout the contact ripple, independently of frame subdivision', () => {
  const impact = pulse();
  const all = pickupParticleOrigins({ ...impact, age: 0.27 }, body, 0.27);
  const split = Array.from({ length: 27 }, (_, i) =>
    pickupParticleOrigins({ ...impact, age: (i + 1) * 0.01 }, body, 0.01),
  ).flat();
  expect(split).toEqual(all);
  expect(all.length).toBeGreaterThanOrEqual(8);
  expect(all.length).toBeLessThanOrEqual(12);
  expect(Math.max(...all.map((p) => p.x)) - Math.min(...all.map((p) => p.x))).toBeGreaterThan(3);
  expect(pickupParticleOrigins({ ...impact, age: 1 }, body, 0.01)).toEqual([]);
  expect(pickupParticleOrigins(impact, body, 0)).toEqual([]);
  const early = pickupParticleOrigins({ ...impact, age: 0.01 }, body, 0.01);
  expect(early.every((p) => p.x > 0.8)).toBe(true);
  expect(all.some((p) => p.x < -1)).toBe(true);
});

test('particle origins respect transparent and damaged body regions for any contact and heading', () => {
  const alpha = { columns: 20, rows: 10, solid: new Uint8Array(200) };
  for (let row = 0; row < 10; row++)
    for (let column = 0; column < 20; column++) {
      if (
        row > 1 &&
        row < 8 &&
        column > 2 &&
        column < 18 &&
        !(row >= 4 && column >= 8 && column < 12)
      )
        alpha.solid[row * 20 + column] = 1;
    }
  for (const [x, y, angle] of [
    [0.12, -0.17, 0.8],
    [-0.31, 0.2, -1.7],
    [0, 0, 2.1],
  ]) {
    const impact = { ...pulse(), origin: { x, y }, angle, age: 0.27 };
    const origins = pickupParticleOrigins(impact, { ...body, alpha }, 0.27);
    expect(origins.length).toBeGreaterThanOrEqual(6);
    for (const point of origins) {
      const column = Math.floor((point.x / body.lengthM + 0.5) * alpha.columns);
      const row = Math.floor((0.5 - point.y / body.widthM) * alpha.rows);
      expect(alpha.solid[row * alpha.columns + column]).toBe(1);
    }
    expect(pickupParticleOrigins(impact, { ...body, alpha }, 0.27)).toEqual(origins);
  }
});
