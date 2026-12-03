import assert from 'node:assert/strict';
import type { Browser, Locator } from 'playwright';

const hostKeysAreCaptured = (target: Locator) =>
  target.evaluate((element) => {
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      code: 'ArrowDown',
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    element.dispatchEvent(event);
    element.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'ArrowDown',
        code: 'ArrowDown',
        bubbles: true,
        composed: true,
      }),
    );
    return event.defaultPrevented;
  });

/** Exercise the public embed, including real page controls and assistive-style activation. */
export async function auditOptInPlay(browser: Browser, origin: string) {
  const activations = ['mouse', 'Enter', 'Space', 'assistive', 'muted', 'nohint'] as const;
  for (const activation of activations) {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 800 },
      reducedMotion: 'reduce',
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let stage = 'mount';
    try {
      await page.goto(
        `${origin}/fixtures/opt-in.html${activation === 'muted' ? '?muted' : activation === 'nohint' ? '?nohint' : ''}`,
      );
      await page.waitForFunction('window.optInAudit?.ride.player');
      stage = 'activation';
      const vehicle = page.getByRole('button', { name: 'Start Joy Ride', exact: true });
      await vehicle.waitFor();
      const native = page.getByRole('button', { name: 'Native action', exact: true });
      await native.focus();
      await page.keyboard.press('Space');
      assert.equal(await page.evaluate('window.optInAudit.nativeClicks'), 1);
      assert.equal(await page.evaluate('window.optInAudit.audioStarts'), 0);
      assert.equal(
        await page.locator('#artwork').evaluate((element) => element.childElementCount),
        0,
      );
      assert.equal(
        await page.locator('#artwork').evaluate((element) => getComputedStyle(element).visibility),
        'visible',
      );
      assert.equal(await vehicle.evaluate((element) => element.tagName), 'DIV');
      assert.equal(await hostKeysAreCaptured(page.locator('#menu button')), false);
      await page.getByRole('textbox', { name: 'Page input' }).fill('Native input still works');
      await vehicle.focus();
      await vehicle.dispatchEvent('keyup', { key: ' ', code: 'Space' });
      assert.equal(
        await page.evaluate('window.optInAudit.audioStarts'),
        0,
        'unpaired release is not consent',
      );
      await vehicle.dispatchEvent('keydown', { key: ' ', code: 'Space' });
      await native.focus();
      await vehicle.focus();
      await vehicle.dispatchEvent('keyup', { key: ' ', code: 'Space' });
      assert.equal(
        await page.evaluate('window.optInAudit.audioStarts'),
        0,
        'blur cancels a pending Space press',
      );
      if (activation === 'mouse' || activation === 'muted' || activation === 'nohint') {
        const anchor = await page.evaluate<{ x: number; y: number; width: number; height: number }>(
          'window.optInAudit.ride.getCarAnchor()',
        );
        await page.mouse.click(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
      } else if (activation === 'assistive') {
        await vehicle.evaluate((element) => (element as HTMLElement).click());
      } else {
        await vehicle.press(activation);
      }
      await vehicle.waitFor({ state: 'detached' });
      if (activation === 'nohint') assert.equal(await page.locator('.jr-vehicle-hint').count(), 0);
      else await page.getByText('Now you can drive', { exact: true }).waitFor();
      assert.equal(
        await page.evaluate('window.optInAudit.audioStarts > 0'),
        activation !== 'muted',
      );
      const canvas = page.locator('canvas[data-jr-play-area]');
      await canvas.focus();
      assert.equal(
        await hostKeysAreCaptured(canvas),
        true,
        'game keys work while the canvas is focused',
      );
      stage = 'driving response';
      await page.keyboard.down('ArrowUp');
      await page.waitForFunction('window.optInAudit.ride.player.state.speedMps > 1');
      await page.keyboard.press('Tab');
      assert.equal(await canvas.evaluate((element) => element.matches(':focus')), false);
      await page.locator('#menu button').focus();
      stage = 'coasting after blur';
      const speedAtBlur = await page.evaluate<number>(
        'window.optInAudit.ride.player.state.speedMps',
      );
      await page.waitForFunction(
        `window.optInAudit.ride.player.state.speedMps < ${Math.max(0.05, speedAtBlur - 0.2)}`,
      );
      await page.keyboard.up('ArrowUp');
      assert.equal(
        await hostKeysAreCaptured(page.locator('#menu button')),
        false,
        'Tab-out restores host widget keys',
      );
      await canvas.focus();
      assert.notEqual(
        await canvas.evaluate((element) => getComputedStyle(element).outlineStyle),
        'none',
      );
      assert.equal(await hostKeysAreCaptured(canvas), true, 'focus can return to driving');
      assert.deepEqual(errors, []);
    } catch (error) {
      throw new Error(
        `${activation} (${stage}): ${String(error)}; page errors: ${errors.join('; ')}`,
        { cause: error },
      );
    } finally {
      await page.close();
    }
  }

  const arrival = await browser.newPage({
    viewport: { width: 1100, height: 800 },
    reducedMotion: 'no-preference',
  });
  let stage = 'animated arrival';
  try {
    await arrival.goto(`${origin}/fixtures/opt-in.html`);
    await arrival.waitForFunction('window.optInAudit?.ride.player?.state.speedMps > 0.2');
    stage = 'arrival movement';
    const start = await arrival.evaluate<{ x: number; y: number }>(
      'window.optInAudit.ride.player.state.position',
    );
    await arrival.waitForFunction(
      `Math.hypot(window.optInAudit.ride.player.state.position.x - ${start.x}, window.optInAudit.ride.player.state.position.y - ${start.y}) > 1`,
    );
    assert.equal(
      await arrival.evaluate('window.optInAudit.audioStarts'),
      0,
      'decorative arrival is silent',
    );
    assert.equal(
      await arrival.locator('#artwork').evaluate((element) => element.childElementCount),
      0,
    );
    assert.equal(
      await arrival.locator('#artwork').evaluate((element) => getComputedStyle(element).visibility),
      'visible',
      'native content survives the decorative arrival',
    );
    await arrival.getByRole('button', { name: 'Native action', exact: true }).focus();
    await arrival.keyboard.press('Space');
    assert.equal(await arrival.evaluate('window.optInAudit.nativeClicks'), 1);
    stage = 'native key and scroll navigation';
    await arrival.locator('body').click({ position: { x: 10, y: 10 } });
    await arrival.evaluate(() => {
      window.addEventListener(
        'keydown',
        (event) => {
          queueMicrotask(() => {
            document.documentElement.dataset.optInKeyPrevented = String(event.defaultPrevented);
          });
        },
        { once: true },
      );
    });
    await arrival.keyboard.press('ArrowDown');
    assert.equal(await arrival.locator('html').getAttribute('data-opt-in-key-prevented'), 'false');
    // WebKit automation does not scroll on arrow keys even on an inert page.
    await arrival.mouse.wheel(0, 240);
    await arrival.waitForFunction('window.scrollY > 0');
    assert.equal(await arrival.evaluate('window.optInAudit.audioStarts'), 0);
  } catch (error) {
    throw new Error(`${stage}: ${String(error)}`, { cause: error });
  } finally {
    await arrival.close();
  }
  return { activations, decorativeArrival: true, nativePageNavigation: true };
}
