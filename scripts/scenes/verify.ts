import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { validateOutcome } from './outcome.ts';
import type { RecordingScene } from './model.ts';

/** Same initialized world, three capture cadences: this catches timing and reset leakage. */
export async function verifyPlayback(page: Page, scene: RecordingScene) {
  const reports = await page.evaluate((durationMs) => {
    const run = (fps: number | null) => {
      window.recordingCapture.reset();
      if (fps)
        for (let i = 0; (i * 1000) / fps < durationMs; i++)
          window.recordingCapture.advanceTo((i * 1000) / fps);
      window.recordingCapture.advanceTo(durationMs);
      return window.recordingCapture.status();
    };
    return { continuous: run(null), sixtyFps: run(60), twelveFps: run(12) };
  }, scene.durationMs);
  assert.deepEqual(
    reports.sixtyFps,
    reports.continuous,
    `${scene.name}: reset or 60 fps changes simulation`,
  );
  assert.deepEqual(
    reports.twelveFps,
    reports.continuous,
    `${scene.name}: 12 fps changes simulation`,
  );
  assert.equal(reports.continuous.physicsSteps, Math.floor((scene.durationMs * 120) / 1000));
  assert.ok(reports.continuous.minimumMargin > 8, `${scene.name}: car leaves the capture frame`);
  validateOutcome(scene, reports.continuous);
  console.log(
    `${scene.name}: checkpoint retakes and 12/60 fps agree (${reports.continuous.physicsSteps} physics steps).`,
  );
}
