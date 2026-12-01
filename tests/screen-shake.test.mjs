import { test } from 'vitest';
import assert from 'node:assert/strict';
test('screen shake regressions', async () => {
  {
    const { ScreenShake, crashShakeEvent, defaultScreenShakeProfiles } =
      await import('../packages/engine/src/rendering/scene/screen-shake.ts');
    assert.equal(crashShakeEvent(0.7), null);
    assert.equal(crashShakeEvent(1), 'crashLow');
    assert.equal(crashShakeEvent(5), 'crashMedium');
    assert.equal(crashShakeEvent(12), 'crashFast');
    const shake = new ScreenShake();
    shake.trigger('crashLow', 1, 1000);
    assert.equal(shake.active, true);
    const first = shake.sample(1000);
    assert.ok(
      Math.hypot(first.x, first.y) > 0,
      'The first frame should move immediately rather than ramping up',
    );
    shake.trigger('crashLow', 1, 1010);
    assert.equal(shake.impulses.length, 1, 'One collision solve must not stack hits');
    assert.deepEqual(shake.sample(1000 + defaultScreenShakeProfiles.crashLow.durationMs), {
      x: 0,
      y: 0,
    });
    assert.equal(shake.active, false);
    shake.setProfiles({ rocketExplosion: { amplitudePx: 6, durationMs: 280 } });
    shake.trigger('rocketExplosion', 3, 2000);
    for (let ms = 2000; ms < 2280; ms += 8) {
      const offset = shake.sample(ms);
      assert.ok(
        Math.abs(offset.x) <= 4 && Math.abs(offset.y) <= 4,
        'Combined shake exceeded the subtle screen-space cap',
      );
    }
    shake.sample(2280);
    assert.equal(shake.active, false);
    shake.trigger('crashFast', 1, 3000);
    shake.setEnabled(false);
    assert.deepEqual(shake.sample(3001), { x: 0, y: 0 });
    shake.trigger('rocketExplosion', 1, 3002);
    assert.equal(shake.active, false);
    shake.setEnabled(true);
    shake.trigger('rocketExplosion', 1, 4000);
    assert.equal(shake.active, true);
    shake.reset();
    assert.equal(shake.active, false);
    shake.trigger('rocketExplosion', 1, 5000);
    const saved = shake.captureState();
    shake.reset();
    shake.restoreState(saved);
    const restoredNow = 5000 + performance.now() - saved.at;
    assert.equal(shake.active, true, 'checkpoint restores the live impulse');
    assert.ok(Math.hypot(...Object.values(shake.sample(restoredNow))) > 0);
    shake.trigger('rocketExplosion', 1, restoredNow + 10);
    assert.equal(shake.impulses.length, 1, 'checkpoint also restores the contact cooldown');
    assert.deepEqual(shake.sample(restoredNow + 300), { x: 0, y: 0 });
    console.log('Crash categories, responsive decay, event profiles, cap, and toggle passed.');
  }
});
