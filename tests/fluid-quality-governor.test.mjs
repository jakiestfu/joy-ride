import { test } from 'vitest';
import assert from 'node:assert/strict';

test('fluid quality governor', async () => {
  const { FluidQualityGovernor } =
    await import('../packages/engine/src/rendering/fluid/fluid-quality-governor.ts');
  const run = (governor, frames, interval, work, active = true, configured = 'high', start = 0) => {
    let time = start;
    const changes = [];
    for (let frame = 0; frame < frames; frame++) {
      time += interval;
      if (governor.sample(time, work, active, configured)) changes.push(governor.limit);
    }
    return { time, changes };
  };

  const healthy = new FluidQualityGovernor();
  assert.deepEqual(run(healthy, 1200, 1000 / 60, 4).changes, [], 'steady 60 FPS never governs');
  assert.equal(healthy.apply('high'), 'high');

  const gpuBound = new FluidQualityGovernor();
  const slow = run(gpuBound, 120, 1000 / 30, 5);
  assert.equal(gpuBound.limit, 'low', 'a steady GPU-bound 30 FPS steps down, then again');
  assert.deepEqual(slow.changes, ['medium', 'low']);
  assert.equal(gpuBound.apply('medium'), 'low', 'the limit caps every configured level');

  const cpuBound = new FluidQualityGovernor();
  run(cpuBound, 300, 1000 / 30, 30);
  assert.equal(cpuBound.limit, 'high', 'slow main-thread frames are not the GPU governor’s to fix');

  const idle = new FluidQualityGovernor();
  run(idle, 300, 1000 / 30, 5, false);
  assert.equal(idle.limit, 'high', 'missed frames without running fluids do not govern');

  const fastDisplay = new FluidQualityGovernor();
  run(fastDisplay, 240, 1000 / 120, 2);
  run(fastDisplay, 600, 1000 / 60, 4, true, 'high', 2000);
  assert.equal(fastDisplay.limit, 'high', 'a 120 Hz display presenting at 60 FPS meets the goal');

  const recovering = new FluidQualityGovernor();
  // Eight misses step down once; the few after it stay below the threshold.
  const overload = run(recovering, 14, 1000 / 30, 5);
  assert.equal(recovering.limit, 'medium');
  const recovered = run(recovering, 60 * 12, 1000 / 60, 4, true, 'high', overload.time);
  assert.deepEqual(recovered.changes, ['high'], 'healthy frames restore the configured level');
  const relapse = run(recovering, 14, 1000 / 30, 5, true, 'high', recovered.time);
  assert.deepEqual(relapse.changes, ['medium'], 'a failed step up steps back down');
  const patient = run(recovering, 60 * 12, 1000 / 60, 4, true, 'high', relapse.time);
  assert.deepEqual(patient.changes, [], 'after a failed step up, the next attempt waits longer');

  const configuredLow = new FluidQualityGovernor();
  run(configuredLow, 300, 1000 / 30, 5, true, 'low');
  assert.equal(configuredLow.apply('low'), 'low', 'the configured floor is never exceeded');

  const restored = new FluidQualityGovernor();
  restored.restoreLimit('low');
  assert.equal(restored.limit, 'low', 'checkpoints restore the governed size');
  restored.restoreLimit(undefined);
  assert.equal(restored.limit, 'high', 'checkpoints without a limit are ungoverned');

  const hitches = new FluidQualityGovernor();
  let time = 0;
  for (let frame = 0; frame < 600; frame++) {
    time += frame % 60 === 0 ? 50 : 1000 / 60;
    hitches.sample(time, 4, true, 'high');
  }
  assert.equal(hitches.limit, 'high', 'one hitch per second is not sustained overload');
});
