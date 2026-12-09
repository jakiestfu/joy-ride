import assert from 'node:assert/strict';
import type { Browser } from 'playwright';
import {
  createAuditPage,
  expectBrowser as expect,
  saveAuditFailure,
} from './browser-audit-page.ts';

/** Hold the real sprite request to verify public readiness and every visible vehicle pass. */
export async function auditVehicleImageReadiness(
  browser: Browser,
  origin: string,
  artifacts?: string,
) {
  const cases = ['loaded', 'failed', 'disposed'] as const;
  for (const outcome of cases) {
    const page = await createAuditPage(
      browser,
      {
        viewport: { width: 1100, height: 800 },
        reducedMotion: 'no-preference',
      },
      artifacts,
    );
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
      // The request gate, rather than elapsed wall time, keeps the image unavailable.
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
      await saveAuditFailure(page, artifacts, `image-${outcome}`);
      throw new Error(
        `${outcome} vehicle image: ${String(error)}; image requests: ${imageRequests.join(', ')}`,
        { cause: error },
      );
    } finally {
      release();
      await page.close();
    }
  }
  await auditEmptyVehicleMask(browser, origin, artifacts);
  return { cases, noPlaceholder: true, readyWaitsForImage: true, emptyMaskRemainsClickable: true };
}

/** Reproduce WebKit's blank alpha readback without relying on GPU/runner timing. */
async function auditEmptyVehicleMask(browser: Browser, origin: string, artifacts?: string) {
  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    const page = await createAuditPage(
      browser,
      {
        viewport: { width: 1100, height: 800 },
        reducedMotion,
      },
      artifacts,
    );
    try {
      await page.addInitScript(() => {
        const masks = new WeakSet<CanvasRenderingContext2D>();
        const draw = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function (...args: unknown[]) {
          const image = args[0];
          if (
            this.canvas.width === 128 &&
            image instanceof HTMLImageElement &&
            image.src.includes('porsche-911-997-top.webp')
          )
            masks.add(this);
          Reflect.apply(draw, this, args);
        };
        const read = CanvasRenderingContext2D.prototype.getImageData;
        CanvasRenderingContext2D.prototype.getImageData = function (
          ...args: Parameters<typeof read>
        ) {
          const pixels = read.apply(this, args);
          if (masks.has(this)) {
            pixels.data.fill(0);
            document.documentElement.dataset.jrAuditEmptyMask = 'true';
          }
          return pixels;
        };
      });
      await page.goto(`${origin}/fixtures/focus.html`);
      await expect(page.locator('html')).toHaveAttribute('data-jr-audit-empty-mask', 'true');
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const audit = window.focusAudit;
              const anchor = audit?.ride.getCarAnchor();
              return (
                !!audit?.ready &&
                !!anchor &&
                anchor.width > 0 &&
                anchor.height > 0 &&
                audit.ride.player?.state.speedMps === 0
              );
            }),
          { message: 'a blank alpha readback retains a parked, clickable vehicle' },
        )
        .toBe(true);
      await page.getByRole('textbox', { name: 'Page input' }).focus();
      const point = await page.evaluate(() => {
        const anchor = window.focusAudit.ride.getCarAnchor()!;
        return {
          x: anchor.x + anchor.width / 2 - scrollX,
          y: anchor.y + anchor.height / 2 - scrollY,
        };
      });
      await page.mouse.click(point.x, point.y);
      await expect(page.locator('canvas[data-jr-overlay]')).toBeFocused();
    } catch (error) {
      await saveAuditFailure(page, artifacts, `empty-mask-${reducedMotion}`);
      throw new Error(`Empty vehicle mask (${reducedMotion}): ${String(error)}`, { cause: error });
    } finally {
      await page.close();
    }
  }
}
