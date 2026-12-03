import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Page } from 'playwright';

/** Check the painted letters across a full sweep and its next loop, not just CSS timing. */
export async function auditHintShimmer(page: Page) {
  const text = page.locator('.jr-vehicle-hint-text');
  const original = await text.textContent();
  await page.waitForFunction(
    (element) => !!element && getComputedStyle(element.parentElement!).opacity === '1',
    await text.elementHandle(),
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => document.fonts.ready);
  await text.evaluate((element) => {
    element.textContent = 'Click to configure';
  });
  const sample = async (phase: number) => {
    await text.evaluate((element, phase) => {
      const animation = element.getAnimations()[0];
      if (!animation) throw new Error('The visible hint has no shimmer animation');
      animation.pause();
      animation.currentTime = Number(animation.effect!.getTiming().duration) * phase;
    }, phase);
    const image = await loadImage(await text.screenshot());
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return { width: image.width, data: context.getImageData(0, 0, image.width, image.height).data };
  };
  try {
    for (const theme of ['light', 'dark']) {
      await text.evaluate((element, theme) => {
        element.style.setProperty('--muted-foreground', theme === 'light' ? '#737373' : '#999999');
        element.style.setProperty('--foreground', theme === 'light' ? '#222222' : '#eeeeee');
      }, theme);
      const base = await sample(0);
      const difference = (frame: typeof base) => {
        let total = 0,
          weighted = 0;
        for (let index = 0; index < base.data.length; index += 4) {
          const amount =
            Math.abs(frame.data[index] - base.data[index]) +
            Math.abs(frame.data[index + 1] - base.data[index + 1]) +
            Math.abs(frame.data[index + 2] - base.data[index + 2]);
          total += amount;
          weighted += amount * ((index / 4) % base.width);
        }
        return { total, center: weighted / total / base.width };
      };
      const left = difference(await sample(0.25));
      const middleFrame = await sample(0.5);
      const middle = difference(middleFrame);
      const right = difference(await sample(0.75));
      assert.ok(
        left.total > 0 && middle.total > 0 && right.total > 0,
        `${theme}: the shine must visibly move`,
      );
      assert.ok(
        left.center < 0.35 &&
          right.center > 0.65 &&
          left.center < middle.center &&
          middle.center < right.center,
        `${theme}: shine must cross the full label: ${JSON.stringify([left, middle, right])}`,
      );
      assert.ok(
        difference(await sample(0.9999)).total < 20,
        `${theme}: the shine must leave the text before resetting`,
      );
      const next = await sample(1.5);
      assert.deepEqual(
        next.data,
        middleFrame.data,
        `${theme}: the next loop must repeat the same sweep`,
      );
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await text.evaluate((element) => getComputedStyle(element).animationName), 'none');
  } finally {
    await text.evaluate((element, original) => {
      element.textContent = original;
      element.style.removeProperty('--muted-foreground');
      element.style.removeProperty('--foreground');
    }, original);
    await page.emulateMedia({ reducedMotion: 'reduce' });
  }
}
