import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { test, vi } from 'vitest';
import { GroundLiquids } from '../packages/engine/src/rendering/fluid/ground-liquids.ts';

test('three deposited oil patches burning together fit the liquid CPU frame budget', () => {
  vi.stubGlobal('window', { devicePixelRatio: 2 });
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, remove() {} }),
  });
  try {
    const liquids = new GroundLiquids('medium');
    const centers = [160, 340, 520];
    centers.forEach((x, index) => {
      for (let dose = 0; dose < 36; dose++)
        liquids.pour(
          'oil',
          { x: x + Math.sin(dose * 0.3) * 12, y: 260 + Math.cos(dose * 0.3) * 8 },
          28,
          0.45,
          { x: 0, y: 0 },
          undefined,
          `patch-${index}`,
        );
    });
    assert.equal(liquids.fields.length, 3);
    liquids.igniteAt({ x: 340, y: 260 }, 180);
    const frameTimes = [];
    for (let frame = 0; frame < 240; frame++) {
      const started = performance.now();
      for (let tick = 0; tick < 2; tick++) {
        liquids.step(1 / 120);
        liquids.burningMasks();
      }
      if (frame >= 60) frameTimes.push(performance.now() - started);
    }
    assert.equal(liquids.burningMasks().length, 3, 'all deposited patches burn during measurement');
    frameTimes.sort((a, b) => a - b);
    const p95 = frameTimes[Math.ceil(frameTimes.length * 0.95) - 1];
    console.log(JSON.stringify({ scenario: 'three deposited oil patches burning', p95Ms: p95 }));
    assert.ok(p95 < 3, `burning-liquid CPU p95 exceeded 3 ms: ${p95.toFixed(2)} ms`);
    liquids.reset();
  } finally {
    vi.unstubAllGlobals();
  }
});
