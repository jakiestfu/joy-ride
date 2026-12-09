import assert from 'node:assert/strict';
import type { Browser, Locator, Page } from 'playwright';
import { auditHintShimmer } from './hint-shimmer-audit.ts';
import {
  createAuditPage,
  expectBrowser as expect,
  saveAuditFailure,
} from './browser-audit-page.ts';

const capturesArrow = (target: Locator) =>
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

async function waitForParkedVehicle(page: Page) {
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
      { message: 'vehicle is decoded, painted, and parked before testing focus' },
    )
    .toBe(true);
}

async function clickVehicle(page: Page) {
  await waitForParkedVehicle(page);
  const point = await page.evaluate(() => {
    const anchor = window.focusAudit.ride.getCarAnchor()!;
    return { x: anchor.x + anchor.width / 2 - scrollX, y: anchor.y + anchor.height / 2 - scrollY };
  });
  await page.mouse.click(point.x, point.y);
}

/** Exercise native focus handoff through the public embed, rather than a simulated session. */
export async function auditFocusedDriving(browser: Browser, origin: string, artifacts?: string) {
  const variants = ['', 'boolean', 'muted', 'nohint', 'autofocus', 'global'] as const;
  for (const variant of variants) {
    const page = await createAuditPage(
      browser,
      {
        viewport: { width: 1100, height: 800 },
        reducedMotion: 'reduce',
      },
      artifacts,
    );
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let stage = 'mount';
    try {
      await page.goto(`${origin}/fixtures/focus.html?${variant}`);
      await waitForParkedVehicle(page);
      const canvas = page.locator('canvas[data-jr-overlay]');
      const native = page.getByRole('button', { name: 'Native action', exact: true });
      if (variant === 'autofocus') await expect(canvas).toBeFocused();
      assert.equal(
        await page.evaluate('window.focusAudit.audioStarts'),
        0,
        'mount and autofocus are silent',
      );
      if (variant === 'global') {
        await native.focus();
        assert.equal(
          await capturesArrow(page.locator('#menu button')),
          true,
          'false retains global input',
        );
        continue;
      }
      if (variant !== 'boolean' && variant !== 'autofocus')
        await page.getByText('Focus the vehicle to drive', { exact: true }).waitFor();
      if (variant === '') await auditHintShimmer(page);
      if (variant === 'boolean')
        assert.equal(await page.locator('.jr-vehicle-hint').count(), 0, 'true has no focus hint');
      await native.focus();
      await page.keyboard.press('Space');
      await expect.poll(() => page.evaluate('window.focusAudit.nativeClicks')).toBe(1);
      assert.equal(await capturesArrow(page.locator('#menu button')), false);
      await page.getByRole('textbox', { name: 'Page input' }).fill('Native input still works');
      stage = 'focus handoff';
      // Finish initial artwork discovery before checking focus for mutations.
      await page.locator('#artwork [data-jr-text-run]').waitFor({ state: 'attached' });
      const artwork = await page.locator('#artwork').innerHTML();
      if (variant === '') {
        await clickVehicle(page);
        await expect(canvas, 'clicking the painted vehicle focuses driving').toBeFocused();
        assert.equal(
          await page.locator('[data-jr-popover-host]').count(),
          0,
          'the first click focuses instead of opening settings',
        );
      } else await canvas.focus();
      assert.equal(
        await page.locator('#artwork').innerHTML(),
        artwork,
        'focus does not rebuild page artwork',
      );
      assert.equal(
        await page.evaluate('window.focusAudit.audioStarts'),
        0,
        'focusing does not start audio',
      );
      if (variant === 'nohint')
        await page.locator('.jr-vehicle-hint').waitFor({ state: 'detached' });
      else await page.getByText('Now you can drive', { exact: true }).waitFor();
      assert.equal(
        await canvas.evaluate((element) => getComputedStyle(element).outlineStyle),
        'none',
        'overlay canvas has no viewport-wide outline',
      );
      assert.equal(await capturesArrow(canvas), true);
      stage = 'driving';
      await page.keyboard.down('ArrowUp');
      await page.waitForFunction('window.focusAudit.ride.player.state.speedMps > 1');
      assert.equal(await page.evaluate('window.focusAudit.audioStarts > 0'), variant !== 'muted');
      await page.keyboard.press('Tab');
      await expect(canvas, 'Tab is not trapped').not.toBeFocused();
      stage = 'coasting after blur';
      const speed = await page.evaluate<number>('window.focusAudit.ride.player.state.speedMps');
      await page.waitForFunction(
        `window.focusAudit.ride.player.state.speedMps < ${Math.max(0.05, speed - 0.2)}`,
      );
      await page.keyboard.up('ArrowUp');
      await page.locator('#menu button').focus();
      assert.equal(
        await capturesArrow(page.locator('#menu button')),
        false,
        'host widget keys return after blur',
      );
      await canvas.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(canvas, 'reverse tab is not trapped').not.toBeFocused();
      await page.keyboard.press('Tab');
      await expect(canvas, 'Tab returns to driving').toBeFocused();
      await native.focus();
      if (variant !== 'boolean')
        await page.getByText('Focus the vehicle to drive', { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    } catch (error) {
      await saveAuditFailure(page, artifacts, `focus-${variant || 'hint'}`);
      throw new Error(
        `${variant || 'hint'} (${stage}): ${String(error)}; page errors: ${errors.join('; ')}`,
        { cause: error },
      );
    } finally {
      await page.close();
    }
  }

  for (const lightDom of [false, true]) {
    const page = await createAuditPage(
      browser,
      {
        viewport: { width: 1100, height: 800 },
        reducedMotion: 'reduce',
      },
      artifacts,
    );
    try {
      await page.goto(`${origin}/fixtures/focus.html?controls${lightDom ? '&lightdom' : ''}`);
      await page.waitForFunction('window.focusAudit?.ready');
      await page.clock.install();
      const canvas = page.locator('canvas[data-jr-overlay]');
      const toolbar = page.locator('[data-jr-toolbar]');
      const volume = toolbar.getByRole('button', { name: /audio/ });
      const info = toolbar.getByRole('button', { name: 'Open controls help' });
      await canvas.focus();
      await page.waitForFunction(
        () =>
          document
            .querySelector('joy-ride-vehicle-toolbar')
            ?.shadowRoot?.querySelector('[data-jr-toolbar]')
            ?.getAttribute('data-visible') === 'true',
      );
      await page.mouse.move(20, 20);
      await volume.click();
      const afterClick = await page.evaluate<number>(
        'window.focusAudit.ride.settings.game.masterVolume',
      );
      assert.ok(afterClick > 0, 'one toolbar click unmutes');
      assert.equal(await capturesArrow(volume), true, 'volume click retains driving ownership');
      await volume.focus();
      await page.keyboard.press('Space');
      assert.equal(
        await page.evaluate('window.focusAudit.ride.settings.game.masterVolume'),
        0,
        'Space activates the toolbar button normally',
      );
      await page.keyboard.press('Tab');
      await expect(info, 'Tab navigates within the toolbar').toBeFocused();
      assert.equal(
        await capturesArrow(info),
        true,
        'Tab within controls retains driving ownership',
      );
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor();
      await page.clock.fastForward(30_001);
      assert.equal(
        await page.evaluate('window.focusAudit.engagement.at(-1)?.detail?.reason'),
        'idle',
        'toolbar and dialog focus never starts a blur timeout',
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      assert.equal(
        await capturesArrow(canvas),
        true,
        'closing help resumes driving without clicking the car',
      );
      await clickVehicle(page);
      await page.getByRole('dialog').waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.getByRole('heading', { name: 'Ordinary page controls' }).click();
      assert.equal(
        await capturesArrow(canvas),
        false,
        'clicking non-focusable page content releases driving',
      );
      await canvas.focus();
      await page.waitForFunction(
        () =>
          !document
            .querySelector('joy-ride-vehicle-toolbar')
            ?.shadowRoot?.querySelector<HTMLElement>('[data-jr-toolbar]')?.inert,
      );
      await volume.focus();
      await expect(volume, 'toolbar is keyboard reachable after refocusing').toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(canvas, 'reverse Tab returns from controls to the vehicle').toBeFocused();
      await page.keyboard.press('Shift+Tab');
      assert.equal(
        await capturesArrow(canvas),
        false,
        'Tab back to the host page releases driving',
      );
    } catch (error) {
      await saveAuditFailure(page, artifacts, `controls-${lightDom ? 'light' : 'shadow'}`);
      throw new Error(
        `Experience focus (${lightDom ? 'light DOM' : 'shadow DOM'}): ${String(error)}`,
        { cause: error },
      );
    } finally {
      await page.close();
    }
  }

  for (const variant of ['', 'global']) {
    const page = await createAuditPage(
      browser,
      {
        viewport: { width: 1100, height: 800 },
        reducedMotion: 'reduce',
      },
      artifacts,
    );
    try {
      await page.goto(`${origin}/fixtures/focus.html?${variant}`);
      await page.waitForFunction('window.focusAudit?.ready');
      await page.clock.install();
      const canvas = page.locator('canvas[data-jr-overlay]');
      const native = page.getByRole('button', { name: 'Native action', exact: true });
      await native.focus();
      await page.keyboard.press('c');
      await page.waitForFunction('window.focusAudit.resets === 1');
      assert.deepEqual(
        await page.evaluate('window.focusAudit.engagement'),
        [],
        'clear and arrival are not engagement',
      );
      await canvas.focus();
      assert.deepEqual(
        await page.evaluate('window.focusAudit.engagement'),
        [],
        'focus alone is not engagement',
      );
      await page.keyboard.down('ArrowUp');
      await page.waitForFunction('window.focusAudit.engagement.length === 1');
      await page.keyboard.up('ArrowUp');
      await native.focus();
      await page.clock.fastForward(15_000);
      assert.equal(
        await page.evaluate('window.focusAudit.engagement.length'),
        1,
        'blur has a grace period',
      );
      await canvas.focus();
      await page.keyboard.press('ArrowUp');
      assert.equal(
        await page.evaluate('window.focusAudit.engagement.length'),
        1,
        'input resumes the existing session',
      );
      await native.focus();
      await page.clock.fastForward(30_001);
      const events = await page.evaluate<
        { event: string; detail?: { durationSeconds: number; reason: string } }[]
      >('window.focusAudit.engagement');
      assert.equal(events.length, 2);
      assert.equal(events[1].event, 'stop');
      assert.equal(events[1].detail?.reason, variant === 'global' ? 'idle' : 'blur');
      assert.ok(
        events[1].detail!.durationSeconds >= 15 && events[1].detail!.durationSeconds < 20,
        'duration excludes the grace period',
      );
      await canvas.focus();
      await page.keyboard.press('ArrowUp');
      await native.focus();
      await page.keyboard.press('Escape');
      await page.waitForFunction('window.focusAudit.engagement.length === 4');
      assert.equal(await page.evaluate('window.focusAudit.engagement[3].detail.reason'), 'exit');
      assert.equal(
        await page.locator('canvas[data-jr-overlay]').count(),
        0,
        'unfocused Escape quits',
      );
      assert.equal(
        await page.evaluate('window.focusAudit.engagement.length'),
        4,
        'disposal does not duplicate the stop',
      );
    } catch (error) {
      await saveAuditFailure(page, artifacts, `engagement-${variant || 'focused'}`);
      throw error;
    } finally {
      await page.close();
    }
  }
  const disposal = await createAuditPage(browser, { reducedMotion: 'reduce' }, artifacts);
  try {
    await disposal.goto(`${origin}/fixtures/focus.html?global`);
    await disposal.waitForFunction('window.focusAudit?.ready');
    await disposal.keyboard.press('ArrowUp');
    await disposal.evaluate('window.focusAudit.ride.dispose()');
    await disposal.waitForFunction('window.focusAudit.engagement.length === 2');
    assert.equal(
      await disposal.evaluate('window.focusAudit.engagement[1].detail.reason'),
      'dispose',
      'API listeners receive the terminal event during teardown',
    );
  } catch (error) {
    await saveAuditFailure(disposal, artifacts, 'disposal');
    throw error;
  } finally {
    await disposal.close();
  }

  const page = await createAuditPage(
    browser,
    {
      viewport: { width: 1100, height: 800 },
      reducedMotion: 'no-preference',
    },
    artifacts,
  );
  try {
    await page.goto(`${origin}/fixtures/focus.html`);
    await page.waitForFunction('window.focusAudit?.ride.player?.state.speedMps > 0.2');
    assert.equal(
      await page.evaluate('window.focusAudit.audioStarts'),
      0,
      'decorative entrance is silent',
    );
    await page.getByRole('button', { name: 'Native action', exact: true }).focus();
    assert.equal(
      await capturesArrow(page.locator('#native')),
      false,
      'entrance does not own host keys',
    );
    // WebKit automation does not scroll on arrow keys even on an inert page.
    await page.mouse.wheel(0, 240);
    await page.waitForFunction('window.scrollY > 0');

    await page.goto(`${origin}/fixtures/focus.html?autofocus&delayed`);
    await page.waitForFunction('window.focusAudit?.ride.player');
    await page.clock.install();
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction('window.focusAudit.ride.player.state.speedMps > 1');
    await page.keyboard.up('ArrowUp');
    await page.getByRole('button', { name: 'Native action', exact: true }).focus();
    await page.clock.fastForward(1700);
    await expect(
      page.locator('canvas[data-jr-play-area]'),
      'delayed entrance never reclaims focus',
    ).not.toBeFocused();
  } catch (error) {
    await saveAuditFailure(page, artifacts, 'arrival');
    throw error;
  } finally {
    await page.close();
  }
  return {
    variants,
    decorativeArrival: true,
    nativePageNavigation: true,
    immediateDriving: true,
    engagement: true,
  };
}
