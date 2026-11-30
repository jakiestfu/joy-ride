import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({
  options: {
    theme: { type: 'string', default: 'both' },
    scene: { type: 'string', default: 'scene-1' },
    'at-ms': { type: 'string', default: '360' },
    seed: { type: 'string', default: '42' },
    vehicle: { type: 'string', default: 'porsche-911-997' },
    output: { type: 'string' },
    readme: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h' },
  },
});
if (values.help) {
  console.log(
    'Capture real vehicle scenes as transparent PNGs. Start pnpm dev first.\n\npnpm screenshots [--theme both|light|dark] [--scene scene-1]\n  [--at-ms 360] [--seed 42] [--vehicle porsche-911-997] [--output screenshots]\n  [--readme]  Frame the scene for README use and save to docs/images.',
  );
  process.exit(0);
}
assert.ok(['both', 'light', 'dark'].includes(values.theme), 'theme must be both, light or dark');
assert.match(values.scene, /^[a-z][a-z0-9-]*$/i, 'scene must be a name such as scene-1');
const atMs = Number(values['at-ms']),
  seed = Number(values.seed);
assert.ok(Number.isFinite(atMs) && atMs > 0 && atMs <= 2000, 'at-ms must be between 0 and 2000');
assert.ok(
  Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff,
  'seed must be an unsigned 32-bit integer',
);
const site = 'http://127.0.0.1:5173';
const response = await fetch(`${site}/__joyride_dev`, { signal: AbortSignal.timeout(3000) }).catch(
  () => null,
);
assert.ok(response?.ok, 'Start pnpm dev at http://127.0.0.1:5173/ before capturing scenes.');
const server = await response.json().catch(() => null);
assert.equal(
  server?.root && resolve(server.root),
  resolve(root, 'apps/site'),
  'Port 5173 must serve this repository.',
);
const output = resolve(root, values.output ?? (values.readme ? 'docs/images' : 'screenshots'));
await mkdir(output, { recursive: true });
if (values.readme) {
  const logo = await readFile(resolve(root, 'packages/ui/assets/joy-ride-logo.svg'), 'utf8');
  await writeFile(
    resolve(output, 'joy-ride-logo-dark.svg'),
    '<!-- Generated from packages/ui/assets/joy-ride-logo.svg; only the foreground color differs. -->\n' +
      logo.replace('<svg ', '<svg color="#f0f6fc" '),
  );
}
const browser = await chromium.launch({
  ...(process.env.JR_CHROME_PATH
    ? { executablePath: process.env.JR_CHROME_PATH }
    : { channel: 'chrome' }),
  headless: true,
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
    const fixture = new URL(
      `${site}/@fs${root}packages/ui/tests/browser/fixtures/scene-capture.html`,
    );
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
    await page.clock.runFor(atMs);
    const { png, ...state } = await page.evaluate(
      (readme) => window.sceneCapture.snapshot(readme),
      values.readme,
    );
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
}
