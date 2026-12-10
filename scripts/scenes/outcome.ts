import assert from 'node:assert/strict';
import type { RecordingScene } from './model.ts';
import type { ScenePlayer } from './player.ts';

/** Real-mechanic assertions live with capture tools; recipes only declare minimum outcomes. */
export function validateOutcome(scene: RecordingScene, status: ReturnType<ScenePlayer['inspect']>) {
  assert.ok(status.minimumMargin > 8, `${scene.name}: vehicle leaves the capture frame`);
  for (const [metric, minimum] of Object.entries(scene.expect ?? {})) {
    const observed = status[metric as keyof typeof status];
    assert.ok(
      typeof observed === 'number' && observed >= minimum,
      `${scene.name}: expected ${metric} >= ${minimum}, observed ${JSON.stringify(observed)}`,
    );
  }
  if (scene.name === 'oil-slick')
    assert.ok(status.minimumGrip < 0.5 && status.donutSteps > 30 && status.turning > 1);
  if (scene.name === 'machine-gun' || scene.name === 'rocket')
    assert.ok(status.events.hit > 0, 'Weapon must hit its target.');
  if (scene.name === 'flamethrower')
    assert.ok(status.events.ignite > 0, 'Flame must ignite its target.');
  if (scene.name === 'ghost-mode')
    assert.ok(status.pose.x > 540 && !(status.events.impact > 0), 'Ghost must cross its wall.');
  if (scene.name === 'boost') assert.ok(status.boosted && status.peakSpeed > 4);
  if (scene.name === 'slow-mo')
    assert.equal(status.speedFactor, 1, 'Slow-mo must ramp back to normal.');
}
