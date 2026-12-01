import { test } from 'vitest';
import assert from 'node:assert/strict';
import { GroundLiquids } from '../packages/engine/src/rendering/fluid/ground-liquids.ts';

function scene() {
  const liquid = new GroundLiquids();
  const calls = [];
  liquid.create = (kind, color, center, pixelsPerMeter) => {
    const field = {
      id: liquid.fields.length + 1,
      kind,
      color,
      center,
      pixelsPerMeter,
      resolution: 192,
      extentM: 4,
      poured: 0,
    };
    field.fluid = {
      densityAt: () => 1,
      grow(factor) {
        return Math.ceil((field.resolution * factor) / 2) * 2;
      },
      pour(amount, _time, point, radius, _flow, _color, from, fromRadius) {
        calls.push({
          amount,
          x: field.center.x / pixelsPerMeter + (point.x / field.resolution - 0.5) * field.extentM,
          fromX:
            field.center.x / pixelsPerMeter + (from.x / field.resolution - 0.5) * field.extentM,
          from,
          point,
          radiusM: (radius * field.extentM) / field.resolution,
          fromRadiusM: (fromRadius * field.extentM) / field.resolution,
        });
      },
    };
    liquid.fields.push(field);
    return field;
  };
  function pour(x, amount) {
    const before = calls.length;
    liquid.pour('oil', { x: x * 100, y: 0 }, 100, amount, { x: 0, y: 0 }, undefined, 'test');
    return calls.slice(before);
  }
  return { liquid, calls, pour };
}

test('a dispenser conserves dose and draws connected, speed-dependent shapes', () => {
  const widths = [];
  for (const hz of [30, 60, 120]) {
    const { liquid, calls, pour } = scene();
    const dt = 1 / hz;
    let previous = pour(0, 6 * dt)[0];
    let movingRadius = 0;
    for (let frame = 1; frame <= 3 * hz; frame++) {
      liquid.lastPours.get('test').age = dt;
      const x = Math.min(4, frame * dt * 4);
      const stroke = pour(x, 6 * dt);
      assert.equal(stroke.length, 1, 'one dose produces one continuous swept stroke');
      const current = stroke[0];
      assert.equal(current.amount, 6 * dt, 'motion cannot create extra liquid');
      assert.ok(Math.abs(current.x - x) < 0.01, 'patch growth preserves world coordinates');
      assert.ok(
        Math.abs(current.fromX - previous.x) < 0.01,
        'successive footprints touch in world space',
      );
      assert.ok(current.radiusM > 0 && Number.isFinite(current.radiusM));
      if (frame === hz) movingRadius = current.radiusM;
      previous = current;
    }
    const pooledRadius = previous.radiusM;
    assert.ok(pooledRadius > movingRadius + 0.5, 'slow flow widens a settled pool');
    assert.ok(Math.abs(calls.reduce((sum, call) => sum + call.amount, 0) - 18 - 6 * dt) < 1e-7);
    widths.push(pooledRadius);
    assert.equal(calls.length, 3 * hz + 1, 'idle time adds no footprint');
  }
  assert.ok(
    Math.max(...widths) - Math.min(...widths) < 0.1,
    'pool width is stable across update rates',
  );
});
