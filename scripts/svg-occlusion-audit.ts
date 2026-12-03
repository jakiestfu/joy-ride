import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Browser } from 'playwright';

/** Offset wet fills must not leave native SVG patterns over the vehicle body. */
export async function auditSvgVehicleOcclusion(browser: Browser, origin: string) {
  const page = await browser.newPage({
    viewport: { width: 900, height: 700 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${origin}/fixtures/clipped-paint-performance.html`);
    await page.waitForFunction(
      'window.ride?.player && !document.querySelector("#measure")?.disabled',
    );
    const center = await page
      .locator('.blob')
      .first()
      .evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.left + 24, y: rect.top + rect.height / 2 };
      });
    await page.evaluate(`window.ride.spawnVehicle({
      vehicle: 'porsche-911-997', at: {xPx: ${center.x}, yPx: ${center.y}}, angleDeg: 90
    })`);
    const tile = page.locator('canvas[data-jr-liquid-text-vehicle]').first();
    await tile.waitFor({ state: 'visible' });
    const image = await loadImage(await page.screenshot());
    // This point is inside the vehicle, over the pattern, and left of the wet fill.
    const point = { x: Math.floor(center.x - 8), y: Math.floor(center.y) };
    const expected = await tile.evaluate((element, point) => {
      const canvas = element as HTMLCanvasElement;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((point.x - rect.left) * canvas.width) / rect.width);
      const y = Math.floor(((point.y - rect.top) * canvas.height) / rect.height);
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return null;
      return Array.from(canvas.getContext('2d')!.getImageData(x, y, 1, 1).data);
    }, point);
    assert(
      expected && expected[3] > 250,
      'vehicle body must cover the native pattern beside the offset fill',
    );
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const actual = Array.from(context.getImageData(point.x, point.y, 1, 1).data);
    assert(
      actual.every((value, index) => Math.abs(value - expected[index]) < 20),
      `native SVG must stay behind the vehicle: expected ${expected}, painted ${actual}`,
    );
    assert.deepEqual(errors, []);
    return { vehicleCoversOffsetPattern: true };
  } catch (error) {
    throw new Error(`SVG vehicle occlusion: ${String(error)}; page errors: ${errors.join('; ')}`, {
      cause: error,
    });
  } finally {
    await page.close();
  }
}
