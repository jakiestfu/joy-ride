import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Browser } from 'playwright';
import type { RecordingScene } from './model.ts';
import { encodeWebP } from './encode.ts';
import { validateOutcome } from './outcome.ts';
import { verifyPlayback } from './verify.ts';

export async function captureScene(
  browser: Browser,
  origin: string,
  scene: RecordingScene,
  options: {
    theme: string;
    verify?: boolean;
    vehicle: string;
    seed: number;
    output: string;
    animated: boolean;
    once: boolean;
    fps: number;
    dpr: number;
    atMs?: number;
    durationMs?: number;
  },
) {
  const directory = join(options.output, scene.group, scene.name);
  await mkdir(directory, { recursive: true });
  const framesDirectory = await mkdtemp(join(tmpdir(), 'joy-ride-scene-'));
  const page = await browser.newPage({ viewport: scene.viewport, deviceScaleFactor: options.dpr });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const url = new URL(`${origin}/fixtures/recording-capture.html`);
    url.search = new URLSearchParams({
      scene: scene.name,
      theme: options.theme,
      vehicle: options.vehicle,
      seed: String(options.seed),
    }).toString();
    await page.goto(url.href);
    if (errors.length) throw new Error(errors.join('\n'));
    await Promise.race([
      page.waitForFunction(() => window.recordingCapture?.ready),
      new Promise((_, reject) => page.once('pageerror', reject)),
    ]);
    if (options.verify) {
      await verifyPlayback(page, scene);
      return;
    }
    const atMs = options.atMs ?? scene.atMs;
    const durationMs = options.durationMs ?? scene.durationMs;
    const frameTimes = options.animated
      ? Array.from({ length: Math.ceil((durationMs * options.fps) / 1000) + 1 }, (_, index) =>
          Math.min(durationMs, (index * 1000) / options.fps),
        )
      : [];
    const frames: string[] = [];
    for (const timeMs of [...new Set([...frameTimes, atMs])].sort((a, b) => a - b)) {
      await page.evaluate((time) => window.recordingCapture.advanceTo(time), timeMs);
      if (frameTimes.includes(timeMs)) {
        const frame = join(framesDirectory, `${String(frames.length).padStart(5, '0')}.png`);
        await page.screenshot({ path: frame, omitBackground: true, animations: 'disabled' });
        frames.push(frame);
      }
      if (timeMs === atMs)
        await page.screenshot({
          path: join(directory, `${options.theme}.png`),
          omitBackground: true,
          animations: 'disabled',
        });
    }
    const status = await page.evaluate(() => window.recordingCapture.status());
    assert.deepEqual(errors, [], `${scene.name}: browser errors`);
    if (options.animated && durationMs >= scene.durationMs) validateOutcome(scene, status);
    if (options.animated) {
      await encodeWebP(
        frames,
        join(directory, `${options.theme}.webp`),
        options.fps,
        options.once,
        600,
      );
    }
    await writeFile(
      join(directory, `${options.theme}.json`),
      JSON.stringify(
        {
          scene: scene.name,
          theme: options.theme,
          seed: options.seed,
          vehicle: options.vehicle,
          physicsHz: 120,
          fps: options.fps,
          dpr: options.dpr,
          frameCount: frames.length,
          status,
        },
        null,
        2,
      ) + '\n',
    );
    console.log(
      `${directory}/${options.theme}${options.animated ? '.webp + .png' : '.png'}\n  ${JSON.stringify(status)}`,
    );
  } catch (error) {
    await page
      .screenshot({ path: join(directory, `${options.theme}-failure.png`), omitBackground: true })
      .catch(() => {});
    throw error;
  } finally {
    await page.evaluate(() => window.recordingCapture?.dispose()).catch(() => {});
    await page.close();
    await rm(framesDirectory, { recursive: true, force: true });
  }
}
