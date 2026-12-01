import { test } from 'vitest';
import assert from 'node:assert/strict';
test('boost visual regressions', async () => {
  {
    const [{ EngineAudio }, { Renderer }, { vehiclePresets }] = await Promise.all([
      import('../packages/engine/src/audio/engine-audio.ts'),
      import('../packages/engine/src/rendering/renderer.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const audio = new EngineAudio(vehiclePresets.porsche911997);
    audio.ready = true;
    audio.active = true;
    let drained = 0;
    audio.engine = {
      ctx: { currentTime: 10 },
      takePops: () => {
        drained++;
        return [
          { time: 9.9, amp: 0.7 },
          { time: 9.1, amp: 0.9 },
        ];
      },
    };
    assert.deepEqual(audio.takeExhaustPops(), [0.7], 'only recent drivetrain pops create flames');
    assert.equal(drained, 1);
    audio.preset = vehiclePresets.electricGt;
    assert.deepEqual(audio.takeExhaustPops(), [], 'electric vehicles do not emit exhaust fire');
    assert.equal(drained, 2, 'electric pop reports are still drained');
    const renderer = Object.create(Renderer.prototype);
    renderer.exhaustBursts = [];
    renderer.queueExhaustPops([0.05, 0.5, 1]);
    assert.equal(renderer.exhaustBursts.length, 2, 'tiny reports are ignored');
    assert.ok(renderer.exhaustBursts[1].lifetime > renderer.exhaustBursts[0].lifetime);
    renderer.queueExhaustPops(Array(12).fill(0.8));
    assert.equal(renderer.exhaustBursts.length, 6, 'queued bursts stay bounded');
    console.log('Exhaust flames follow recent drivetrain pops and keep a bounded burst queue.');
  }
});
