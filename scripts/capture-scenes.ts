import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { chromium } from 'playwright';
import { browserFixtureOrigin, startBrowserFixtures } from './browser-fixtures.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const execFileAsync = promisify(execFile);
const { values } = parseArgs({
  options: {
    theme: { type: 'string', default: 'both' },
    scene: { type: 'string', default: 'scene-1' },
    'at-ms': { type: 'string', default: '360' },
    seed: { type: 'string', default: '42' },
    vehicle: { type: 'string', default: 'porsche-911-997' },
    output: { type: 'string' },
    readme: { type: 'boolean', default: false },
    animate: { type: 'boolean', default: false },
    once: { type: 'boolean', default: false },
    'animation-ms': { type: 'string', default: '1200' },
    fps: { type: 'string', default: '20' },
    help: { type: 'boolean', short: 'h' },
  },
});
if (values.help) {
  console.log(
    'Capture real vehicle scenes as transparent PNGs. Browser fixtures start automatically.\n\npnpm screenshots [--theme both|light|dark] [--scene scene-1]\n  [--at-ms 360] [--seed 42] [--vehicle porsche-911-997] [--output screenshots]\n  [--readme]  Frame the scene for README use and save to docs/images.\n  [--once] [--fps 20]  Animate through the stop and smoke fading, then hold the final frame.\n  [--animate] [--animation-ms 1200] [--fps 20]  Create a fixed-duration loop instead.\n  Animation encoding requires ImageMagick. One-shot captures must settle within 20 seconds.',
  );
  process.exit(0);
}
assert.ok(['both', 'light', 'dark'].includes(values.theme), 'theme must be both, light or dark');
assert.match(values.scene, /^[a-z][a-z0-9-]*$/i, 'scene must be a name such as scene-1');
const atMs = Number(values['at-ms']),
  seed = Number(values.seed),
  animationMs = Number(values['animation-ms']),
  fps = Number(values.fps);
assert.ok(Number.isFinite(atMs) && atMs > 0 && atMs <= 2000, 'at-ms must be between 0 and 2000');
assert.ok(
  Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff,
  'seed must be an unsigned 32-bit integer',
);
assert.ok(Number.isInteger(animationMs) && animationMs >= 100 && animationMs <= 5000);
assert.ok(Number.isInteger(fps) && fps >= 1 && fps <= 30);
const frameIntervalMs = 1000 / fps;
const animated = values.animate || values.once;
const frameTimes = animated
  ? Array.from(
      { length: Math.ceil((values.once ? 20_000 : animationMs) / frameIntervalMs) },
      (_, index) => Math.round(16 + index * frameIntervalMs),
    )
  : [];
const output = resolve(root, values.output ?? (values.readme ? 'docs/images' : 'screenshots'));
await mkdir(output, { recursive: true });
if (values.readme) {
  const logo = await readFile(resolve(root, 'packages/ui/assets/joy-ride-logo.svg'), 'utf8');
  await writeFile(
    resolve(output, 'joy-ride-logo.svg'),
    '<!-- Generated from packages/ui/assets/joy-ride-logo.svg for the README. -->\n' +
      logo.replace(
        /(<svg\b[^>]*>)/,
        `$1
  <style>
    :root { color: #000; }
    @media (prefers-color-scheme: dark) {
      :root { color: #f0f6fc; }
    }
  </style>`,
      ),
  );
}
const fixtures = await startBrowserFixtures();
const browser = await chromium
  .launch({
    ...(process.env.JR_CHROME_PATH
      ? { executablePath: process.env.JR_CHROME_PATH }
      : { channel: 'chrome' }),
    headless: true,
  })
  .catch(async (error: unknown) => {
    await fixtures.close();
    throw error;
  });
try {
  for (const theme of values.theme === 'both' ? ['light', 'dark'] : [values.theme]) {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
      deviceScaleFactor: 2,
      reducedMotion: 'no-preference',
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((initial) => {
      let state = initial;
      Math.random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
      };
    }, seed);
    const epoch = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time: epoch });
    const fixture = new URL(`${browserFixtureOrigin}/fixtures/scene-capture.html`);
    fixture.search = new URLSearchParams({ theme, vehicle: values.vehicle }).toString();
    await Promise.race([
      (async () => {
        await page.goto(fixture.href, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => window.sceneCapture?.ready);
      })(),
      new Promise((_, reject) => page.once('pageerror', reject)),
    ]);
    // Load/paint assets while parked, then advance every simulation frame instead of sleeping.
    await page.clock.pauseAt(new Date(epoch.getTime() + 30_000));
    await page.clock.runFor(96);
    await page.evaluate((scene) => window.sceneCapture.start(scene), values.scene);
    const frameDirectory = animated ? await mkdtemp(join(tmpdir(), 'joy-ride-scene-')) : undefined;
    const frames: string[] = [];
    let snapshot: ReturnType<NonNullable<Window['sceneCapture']>['snapshot']> | undefined;
    let finalStatus: ReturnType<NonNullable<Window['sceneCapture']>['status']> | undefined;
    try {
      let elapsedMs = 0;
      for (const time of [...new Set([...frameTimes, atMs])].sort((a, b) => a - b)) {
        await page.clock.runFor(time - elapsedMs);
        elapsedMs = time;
        if (frameDirectory && frameTimes.includes(time)) {
          const frame = await page.evaluate(
            (readme) => window.sceneCapture.frame(readme),
            values.readme,
          );
          const path = join(frameDirectory, `${String(frames.length).padStart(4, '0')}.png`);
          await writeFile(path, Buffer.from(frame, 'base64'));
          frames.push(path);
        }
        if (time === atMs) {
          snapshot = await page.evaluate(
            (readme) => window.sceneCapture.snapshot(readme),
            values.readme,
          );
        }
        if (values.once && snapshot && frameTimes.includes(time)) {
          finalStatus = await page.evaluate(() => window.sceneCapture.status());
          if (finalStatus.settled) {
            await page.evaluate(() => window.sceneCapture.stop());
            break;
          }
        }
      }
      assert.ok(
        !values.once || finalStatus?.settled,
        `Scene did not stop and clear its smoke within 20 seconds: ${JSON.stringify(finalStatus)}`,
      );
      if (frameDirectory) {
        const animatedFile = resolve(
          output,
          `${values.scene}${theme === 'dark' ? '-dark' : ''}.webp`,
        );
        const frameArgs = frames.flatMap((frame, index) => [
          '-delay',
          String(
            !values.once && index === frames.length - 1 ? 60 : Math.round(frameIntervalMs / 10),
          ),
          frame,
        ]);
        const encodedFile = join(frameDirectory, 'animation.webp');
        await execFileAsync('magick', [
          ...frameArgs,
          '-loop',
          values.once ? '1' : '0',
          '-quality',
          '84',
          '-define',
          'webp:method=5',
          encodedFile,
        ]);
        await copyFile(encodedFile, animatedFile);
        console.log(
          `${animatedFile}\n  ${frames.length} frames, ${fps} fps, transparent WebP${values.once ? `, one shot, settled at ${elapsedMs} ms` : ', looping'}`,
        );
        if (values.once) console.log(`  Final state: ${JSON.stringify(finalStatus)}`);
      }
    } finally {
      if (frameDirectory) await rm(frameDirectory, { recursive: true, force: true });
    }
    assert.ok(snapshot, 'The still frame was not captured');
    const { png, ...state } = snapshot;
    assert.deepEqual(errors, [], 'Scene must render without browser errors');
    assert.ok(
      state.visible > 1000 && state.transparent > 1000,
      'PNG must contain a visible vehicle and transparent background',
    );
    if (values.scene === 'scene-1') {
      assert.ok(state.red > 10, 'The braking frame must include illuminated red brake lights');
      assert.ok(
        state.controls.action || (state.controls.brake ?? 0) > 0,
        'Arrival has finished; choose an earlier --at-ms to capture braking.',
      );
      for (const label of ['Smoke', 'Tire marks']) {
        assert.ok(
          (state.memory.find((group) => group.label === label)?.bytes ?? 0) > 0,
          `${label} must be rendered; smoke requires WebGL2.`,
        );
      }
    }
    const file = resolve(output, `${values.scene}${theme === 'dark' ? '-dark' : ''}.png`);
    await writeFile(file, Buffer.from(png, 'base64'));
    console.log(
      `${file}\n  ${state.width}×${state.height}, ${atMs} ms, ${state.speedMps.toFixed(1)} m/s, headlights ${state.lights.headlights ? 'on' : 'off'}`,
    );
    await page.evaluate(() => window.sceneCapture.dispose());
    await page.close();
  }
} finally {
  await browser.close();
  await fixtures.close();
}
