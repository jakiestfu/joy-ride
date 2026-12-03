import assert from 'node:assert/strict';
import type { Browser } from 'playwright';

/** Hold the real sprite request to verify public readiness and every visible vehicle pass. */
export async function auditVehicleImageReadiness(browser: Browser, origin: string) {
  const cases = ['loaded', 'failed', 'disposed'] as const;
  for (const outcome of cases) {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 800 },
      reducedMotion: 'no-preference',
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requested = page.waitForRequest(
      (request) =>
        request.resourceType() === 'image' && request.url().includes('subaru-wrx-top.webp'),
    );
    const imageRequests: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'image') imageRequests.push(request.url());
    });
    try {
      await page.route('**/*subaru-wrx-top.webp*', async (route) => {
        if (route.request().resourceType() !== 'image') return route.continue();
        await gate;
        if (outcome === 'failed') await route.abort();
        else await route.continue();
      });
      await page.goto(`${origin}/fixtures/focus.html?muted&vehicle=subaru-wrx-2024`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForFunction('window.focusAudit?.ride');
      await requested;
      await page.waitForTimeout(200);
      assert.equal(
        await page.evaluate('window.focusAudit.ready'),
        false,
        'ready waits for the selected image',
      );
      assert.equal(await page.evaluate('window.focusAudit.ride.player'), null);
      assert.equal(
        await page.evaluate('window.focusAudit.ride.getCarAnchor()'),
        null,
        'no invisible vehicle hint or click target',
      );
      const hasPaint = await page.locator('canvas[data-jr-overlay]').evaluate((canvas) => {
        const c = canvas as HTMLCanvasElement;
        const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        return pixels.some((alpha, index) => index % 4 === 3 && alpha !== 0);
      });
      assert.equal(hasPaint, false, 'pending images draw no body, wheels, shadows, or lights');
      if (outcome === 'disposed') await page.evaluate('window.focusAudit.ride.dispose()');
      release();
      if (outcome === 'loaded') {
        await page.waitForFunction('window.focusAudit.ready');
        await page.waitForFunction('window.focusAudit.ride.getCarAnchor() !== null');
        assert.equal(
          await page.evaluate('window.focusAudit.ride.player.state.vehicle'),
          'subaru-wrx-2024',
        );
      } else {
        await page.waitForFunction('window.focusAudit.readyError !== null');
        assert.equal(await page.evaluate('window.focusAudit.ready'), false);
        assert.equal(
          await page.locator('[data-jr-embed]').count(),
          0,
          'failed or disposed initialization cleans up',
        );
      }
    } catch (error) {
      throw new Error(
        `${outcome} vehicle image: ${String(error)}; image requests: ${imageRequests.join(', ')}`,
        { cause: error },
      );
    } finally {
      release();
      await page.close();
    }
  }
  return { cases, noPlaceholder: true, readyWaitsForImage: true };
}
