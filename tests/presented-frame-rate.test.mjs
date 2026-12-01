import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { PresentedFrameRate } from '../packages/engine/src/game/presented-frame-rate.ts';

const measure = (hz) => {
  const meter = new PresentedFrameRate();
  for (let frame = 0; frame <= hz; frame++) meter.sample((frame * 1000) / hz);
  return meter.sample(1000 + 1000 / hz);
};

describe('presented frame rate', () => {
  it('reports frame counts at the actual refresh rate, including rates over 240 Hz', () => {
    for (const hz of [60, 120, 300]) assert.ok(Math.abs(measure(hz) - hz) < 1, `${hz} Hz`);
  });

  it('counts a long frame as elapsed time instead of averaging reciprocal frame intervals', () => {
    const meter = new PresentedFrameRate();
    for (let frame = 0; frame <= 30; frame++) meter.sample(frame * 10);
    const fps = meter.sample(550);
    assert.ok(fps > 50 && fps < 60, `${fps} FPS`);
  });

  it('clears a stale reading after an inactive tab or a reset', () => {
    const meter = new PresentedFrameRate();
    for (let frame = 0; frame <= 60; frame++) meter.sample((frame * 1000) / 120);
    assert.ok(meter.sample(510) > 0);
    assert.equal(meter.sample(2000), 0);
    meter.sample(2010);
    meter.reset();
    assert.equal(meter.sample(2020), 0);
  });
});
