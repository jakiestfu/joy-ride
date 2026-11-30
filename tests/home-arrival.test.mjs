import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { driveHereArrival } from '../packages/browser/src/vehicle/vehicle-arrival.ts';

test('Drive here enters from the car’s current side of the destination', () => {
  vi.stubGlobal('window', { scrollX: 20, scrollY: 40 });
  try {
    const target = {
      getBoundingClientRect: () => ({ left: 100, top: 100, width: 100, height: 100 }),
    };
    const angles = [
      [{ xPx: 170, yPx: 290, angleRad: 0 }, -Math.PI / 2],
      [{ xPx: 170, yPx: 90, angleRad: 0 }, Math.PI / 2],
      [{ xPx: 70, yPx: 190, angleRad: 0 }, 0],
      [{ xPx: 270, yPx: 190, angleRad: 0 }, Math.PI],
    ];
    for (const [origin, expected] of angles) {
      const actual = driveHereArrival(target, origin).approach.angleRad;
      assert.ok(
        Math.abs(Math.atan2(Math.sin(actual - expected), Math.cos(actual - expected))) < 1e-10,
      );
    }
    assert.equal(
      driveHereArrival(target, { xPx: 170, yPx: 190, angleRad: Math.PI / 4 }).approach.angleRad,
      -Math.PI / 4,
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
