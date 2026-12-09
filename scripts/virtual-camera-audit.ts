import assert from 'node:assert/strict';
import type { Browser } from 'playwright';
import {
  createAuditPage,
  expectBrowser as expect,
  saveAuditFailure,
} from './browser-audit-page.ts';

/** Native layout, canonical collision coordinates, and GPU surfaces stay bounded far off-page. */
export async function auditVirtualCamera(browser: Browser, origin: string, artifacts?: string) {
  const directions = ['left', 'right', 'up', 'down'] as const;
  for (const direction of directions) {
    const page = await createAuditPage(
      browser,
      { viewport: { width: 1200, height: 800 } },
      artifacts,
    );
    try {
      await page.goto(`${origin}/fixtures/virtual-camera.html`);
      await page.waitForFunction('window.driveReview?.world');
      const result = await page.evaluate(async (direction) => {
        const { world, session } = window.driveReview;
        const camera = world.renderer;
        const sim = world.sim;
        const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
        const target = document.querySelector<HTMLElement>('#target')!;
        const controls = document.querySelector<HTMLElement>('#controls')!;
        const size = () => ({
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        });
        const canonical = () =>
          camera.documentProjection.viewportRectToDocument(
            target.getBoundingClientRect(),
            camera.virtualOffset(),
          );
        const initial = {
          size: size(),
          canvas: { width: canvas.width, height: canvas.height },
          target: canonical(),
          controls: controls.getBoundingClientRect().toJSON(),
          origin: (document.querySelector('main') as HTMLElement).style.transformOrigin,
          translate: (document.querySelector('main') as HTMLElement).style.translate,
        };
        const start = { ...sim.body.position };
        // Traverse the boundary slowly, then cover a distance large enough to expose
        // runaway overflow. The real session continues to step and present throughout.
        for (let i = 1; i <= 65; i++) {
          await new Promise(requestAnimationFrame);
          const distance = i <= 40 ? i * 50 : (i - 40) * 8000;
          sim.body.position = {
            x:
              start.x +
              (direction === 'left' ? -distance : direction === 'right' ? distance : 0) /
                camera.documentScale(),
            y:
              start.y +
              (direction === 'up' ? distance : direction === 'down' ? -distance : 0) /
                camera.documentScale(),
          };
          camera.followDocument(sim);
        }
        const far = {
          size: size(),
          canvas: { width: canvas.width, height: canvas.height },
          target: canonical(),
          screen: camera.screen(sim.body.position),
          controls: controls.getBoundingClientRect().toJSON(),
          inert: document.querySelector('main')!.inert,
          opacity: getComputedStyle(document.querySelector('main')!).opacity,
        };
        let sceneMutations = 0;
        const observer = new MutationObserver((records) => {
          sceneMutations += records.length;
        });
        observer.observe(document.querySelector('main')!, { attributes: true });
        observer.observe(document.body, { attributes: true });
        for (let i = 0; i < 15; i++) {
          await new Promise(requestAnimationFrame);
          sim.body.position.x += direction === 'left' ? -20 : direction === 'right' ? 20 : 0;
          sim.body.position.y += direction === 'up' ? 20 : direction === 'down' ? -20 : 0;
          camera.followDocument(sim);
        }
        observer.disconnect();
        sim.body.position = start;
        camera.resumeFollow();
        camera.followDocument(sim);
        const returned = {
          target: canonical(),
          inert: document.querySelector('main')!.inert,
          opacity: getComputedStyle(document.querySelector('main')!).opacity,
        };
        session.dispose();
        const restored = {
          size: size(),
          translate: (document.querySelector('main') as HTMLElement).style.translate,
          origin: (document.querySelector('main') as HTMLElement).style.transformOrigin,
          inert: document.querySelector('main')!.inert,
          animations: document.querySelector('main')!.getAnimations().length,
        };
        return { initial, far, returned, restored, sceneMutations };
      }, direction);
      assert.deepEqual(
        result.far.size,
        result.initial.size,
        `${direction}: native document grows with distance`,
      );
      assert.deepEqual(
        result.far.canvas,
        result.initial.canvas,
        `${direction}: canvas grows with distance`,
      );
      assert.deepEqual(
        result.far.controls,
        result.initial.controls,
        `${direction}: fixed controls moved`,
      );
      assert.ok(
        result.far.inert && result.far.opacity === '0',
        `${direction}: distant page remains interactive/painted`,
      );
      assert.equal(result.sceneMutations, 0, `${direction}: distant camera rewrites DOM styles`);
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        assert.ok(
          Math.abs(result.far.target[key] - result.initial.target[key]) < 0.1,
          `${direction}: distant ${key} collision coordinate drifted`,
        );
        assert.ok(
          Math.abs(result.returned.target[key] - result.initial.target[key]) < 0.1,
          `${direction}: returning ${key} collision coordinate drifted`,
        );
      }
      assert.ok(
        result.far.screen.x > 0 &&
          result.far.screen.x < 1200 &&
          result.far.screen.y > 0 &&
          result.far.screen.y < 800,
        `${direction}: camera lost the car`,
      );
      assert.equal(result.returned.inert, false, `${direction}: page stays inert after returning`);
      assert.equal(result.returned.opacity, '1', `${direction}: page stays hidden after returning`);
      assert.equal(result.restored.inert, false);
      assert.equal(
        result.restored.translate,
        result.initial.translate,
        'host translation survives camera travel',
      );
      assert.equal(
        result.restored.origin,
        result.initial.origin,
        'host transform origin is restored',
      );
      assert.equal(result.restored.animations, 0, 'disposal removes camera effects');
      await expect
        .poll(
          () =>
            page.evaluate(() => ({
              width: document.documentElement.scrollWidth,
              height: document.documentElement.scrollHeight,
            })),
          { message: 'native overflow settles after camera effects are removed' },
        )
        .toEqual(result.initial.size);
      await expect(page.getByRole('button', { name: 'Page control' })).toBeEnabled();
    } catch (error) {
      await saveAuditFailure(page, artifacts, direction);
      throw new Error(`Virtual camera (${direction}): ${String(error)}`, { cause: error });
    } finally {
      await page.close();
    }
  }

  const page = await createAuditPage(
    browser,
    {
      viewport: { width: 1200, height: 800 },
      deviceScaleFactor: 2,
    },
    artifacts,
  );
  try {
    await page.goto(`${origin}/fixtures/virtual-camera.html?paint`);
    await page.waitForFunction('window.driveReview?.world');
    await expect
      .poll(() => page.evaluate(() => window.__driveDrawCounts?.['liquid field reseeds'] ?? 0))
      .toBeGreaterThanOrEqual(12);
    // Let initial backings and native layout settle before measuring live fields.
    await page.waitForTimeout(300);
    const result = await page.evaluate(async () => {
      const { world } = window.driveReview;
      const camera = world.renderer;
      window.__driveDrawCounts = {};
      window.__drivePerf = {};
      const frames: number[] = [];
      let previous = performance.now();
      for (let frame = 0; frame < 180; frame++) {
        world.sim.body.position = camera.worldFromDocument({
          x: 100 + Math.sin(frame / 35) * 500,
          y: 200,
        });
        world.sim.body.velocity = { x: 8, y: 0 };
        camera.resumeFollow();
        camera.followDocument(world.sim);
        const time = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
        frames.push(time - previous);
        previous = time;
      }
      return {
        counts: window.__driveDrawCounts,
        contacts: window.__drivePerf?.['liquid.drag']?.count ?? 0,
        fps: (frames.length * 1000) / frames.reduce((sum, frame) => sum + frame, 0),
        overlayAnimations: Array.from(
          document.querySelectorAll('[data-jr-liquid-text-vehicle]'),
        ).map((canvas) => canvas.getAnimations().length),
        offset: camera.virtualOffset(),
      };
    });
    assert.ok(Math.abs(result.offset.x) > 1, 'paint test must actually translate the page');
    assert.ok(result.contacts > 0, 'paint test must exercise tire/liquid interaction');
    assert.equal(
      result.counts['liquid field reseeds'] ?? 0,
      0,
      'camera translation must preserve existing pigment and deformed liquid fields',
    );
    assert.ok(result.overlayAnimations.length > 0, 'native paint content needs vehicle overlays');
    assert.ok(
      result.overlayAnimations.every((count) => count === 0),
      'camera must not translate viewport-owned paint overlays a second time',
    );
    return {
      directions,
      boundedDocument: true,
      boundedCanvas: true,
      canonicalGeometry: true,
      paint: result,
    };
  } catch (error) {
    await saveAuditFailure(page, artifacts, 'paint-translation');
    throw new Error(`Virtual camera (paint): ${String(error)}`, { cause: error });
  } finally {
    await page.close();
  }
}
