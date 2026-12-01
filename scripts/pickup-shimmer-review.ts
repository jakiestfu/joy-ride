import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { fileURLToPath } from 'node:url';
import { browserFixtureOrigin, startBrowserFixtures } from './browser-fixtures.ts';

const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const url = `${browserFixtureOrigin}/fixtures/pickup-shimmer.html`;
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
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource'))
      errors.push(msg.text());
  });
  await page.goto(url);
  await page.waitForFunction(() => !!window.pickupReview);
  await page.evaluate(() => window.pickupReview.freeze(0.43));
  const submitted = await page.evaluate(() => {
    window.__driveDrawCounts = {};
    window.pickupReview.draw();
    return window.__driveDrawCounts['pickup shader passes'];
  });
  assert.ok(submitted > 0, 'The preview submits its refraction shader');
  await page.screenshot({ path: '/tmp/pickup-webgl2.png' });
  const directional = await page.evaluate(() => {
    const { freeze } = window.pickupReview;
    const ctx = document.querySelector('canvas')!.getContext('2d')!;
    freeze(0);
    const base = ctx.getImageData(0, 0, 1100, 900).data;
    function centroid(angle: number, progress: number) {
      freeze(progress, { angle, color: '#349dff' });
      const pixels = ctx.getImageData(0, 0, 1100, 900).data;
      let sx = 0,
        sy = 0,
        weight = 0;
      for (let y = 100; y < 850; y++)
        for (let x = 50; x < 1100; x++) {
          const i = (y * 1100 + x) * 4;
          // Follow colored charge, independently of the immediate local refraction.
          const diff = Math.max(0, pixels[i + 2] - pixels[i] - (base[i + 2] - base[i]) - 10);
          sx += x * diff;
          sy += y * diff;
          weight += diff;
        }
      return { x: sx / weight, y: sy / weight, weight };
    }
    const front = [centroid(Math.PI, 0.1), centroid(Math.PI, 0.3)];
    const side = [centroid(-Math.PI / 2, 0.1), centroid(-Math.PI / 2, 0.3)];
    freeze(0.43, { angle: Math.PI, color: '#349dff' });
    const peak = ctx.getImageData(0, 0, 1100, 900).data;
    let surfacePixels = 0,
      coloredPixels = 0;
    // Interior roof/glass/body pixels exclude silhouette and its luminous rim.
    for (let y = 370; y < 550; y++)
      for (let x = 260; x < 950; x++) {
        const i = (y * 1100 + x) * 4;
        if (base[i + 3] < 240) continue;
        surfacePixels++;
        const saturationGain = peak[i + 2] - peak[i] - (base[i + 2] - base[i]);
        if (saturationGain > 22 && peak[i + 2] - peak[i + 1] > 8) coloredPixels++;
      }
    function fadeEnergy(progress: number) {
      freeze(progress, { angle: Math.PI, color: '#349dff' });
      const pixels = ctx.getImageData(0, 0, 1100, 900).data;
      let energy = 0;
      for (let y = 370; y < 550; y++)
        for (let x = 260; x < 950; x++) {
          const i = (y * 1100 + x) * 4;
          energy +=
            Math.abs(pixels[i] - base[i]) +
            Math.abs(pixels[i + 1] - base[i + 1]) +
            Math.abs(pixels[i + 2] - base[i + 2]);
        }
      return energy / (690 * 180);
    }
    const fade = [fadeEnergy(0.43), fadeEnergy(0.7), fadeEnergy(0.92)];
    return { front, side, fade, surfaceColorCoverage: coloredPixels / surfacePixels };
  });
  assert.ok(
    directional.surfaceColorCoverage > 0.3,
    `Pickup color must cover the body interior: ${directional.surfaceColorCoverage}`,
  );
  assert.ok(directional.front[0].x - directional.front[1].x > 150, JSON.stringify(directional));
  assert.ok(directional.side[1].y - directional.side[0].y > 30, JSON.stringify(directional));
  assert.ok(
    directional.fade[0] > directional.fade[1] && directional.fade[1] > directional.fade[2],
    'The illuminated surface fades evenly after charging',
  );
  assert.ok(
    directional.fade[2] < directional.fade[0] * 0.12,
    'The force field releases the body by the end of the pulse',
  );
  const silhouette = await page.evaluate(() => {
    const review = window.pickupReview;
    function capture(progress: number, velocity = 22, angle = Math.PI) {
      review.freeze(progress, { color: '#349dff', velocity, angle });
      const state = review.effect.captureState();
      state[0].variation = 0.37;
      review.effect.restoreState(state);
      return review.bodyPixels().data;
    }
    function profile(data: Uint8ClampedArray) {
      const width = 400,
        height = data.length / (400 * 4);
      let left = width,
        right = 0;
      const centerline = [];
      for (let x = 0; x < width; x++) {
        let sum = 0,
          ySum = 0;
        for (let y = 0; y < height; y++) {
          const alpha = data[(y * width + x) * 4 + 3];
          if (alpha > 200) {
            sum++;
            ySum += y;
          }
        }
        if (sum > 20) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          centerline.push(ySum / sum);
        }
      }
      const mean = centerline.reduce((a, b) => a + b, 0) / centerline.length;
      const bend = Math.sqrt(
        centerline.reduce((sum, y) => sum + (y - mean) ** 2, 0) / centerline.length,
      );
      return { width: right - left, bend };
    }
    const baseline = capture(0);
    const peak = capture(0.3);
    const motion = [0, 0.1, 0.18, 0.3, 0.45, 0.62, 0.7, 0.9].map((progress) => ({
      progress,
      ...profile(capture(progress)),
    }));
    const slow = capture(0.18, 0);
    const fast = capture(0.18, 32);
    const side = capture(0.18, 32, Math.PI / 2);
    const faded = capture(0.995);
    let original = 0,
      added = 0,
      removed = 0,
      speedDifference = 0,
      angleDifference = 0,
      fadeDifference = 0;
    for (let i = 3; i < baseline.length; i += 4) {
      if (baseline[i] > 230) original++;
      if (baseline[i] < 20 && peak[i] > 200) added++;
      if (baseline[i] > 230 && peak[i] < 40) removed++;
      speedDifference += Math.abs(fast[i] - slow[i]);
      angleDifference += Math.abs(fast[i] - side[i]);
      fadeDifference += Math.abs(faded[i] - baseline[i]);
    }
    const pixels = baseline.length / 4;
    return {
      added: added / original,
      removed: removed / original,
      motion,
      speedDifference: speedDifference / pixels,
      angleDifference: angleDifference / pixels,
      fadeDifference: fadeDifference / pixels,
    };
  });
  assert.ok(
    silhouette.added + silhouette.removed > 0.002,
    `The body must change its actual opaque silhouette, replacing its original footprint: ${JSON.stringify(silhouette)}`,
  );
  assert.ok(
    silhouette.speedDifference > 0.1 && silhouette.angleDifference > 0.1,
    'Intercept speed and angle must both change the displaced body alpha',
  );
  assert.ok(
    silhouette.fadeDifference < 1,
    'The body silhouette returns to its original shape after the pulse',
  );
  assert.ok(
    silhouette.motion.every((frame) => frame.bend < silhouette.motion[0].bend + 1.5),
    'The pressure pulse keeps a straight centerline instead of bending like a flag',
  );
  assert.ok(
    silhouette.motion.every(
      (frame) =>
        Math.abs(frame.width - silhouette.motion[0].width) < silhouette.motion[0].width * 0.05,
    ),
    'The radial refraction stays local instead of squeezing or stretching the whole vehicle',
  );
  const radial = await page.evaluate(() => {
    const review = window.pickupReview;
    function weighted(origin: { x: number; y: number }, progress: number) {
      review.freeze(0, { color: '#349dff', origin, velocity: 0, angle: 0 });
      const base = review.bodyPixels();
      review.freeze(progress);
      const data = review.bodyPixels().data;
      let x = 0,
        y = 0,
        energy = 0,
        spread = 0;
      const cx = 200 + origin.x * 272,
        cy = base.height / 2 - origin.y * (base.height - 128);
      for (let i = 0; i < data.length; i += 4) {
        if (base.data[i + 3] < 200) continue;
        const weight = Math.max(0, data[i + 2] - data[i] - (base.data[i + 2] - base.data[i]) - 10);
        const px = (i / 4) % base.width,
          py = Math.floor(i / 4 / base.width);
        x += px * weight;
        y += py * weight;
        energy += weight;
        spread += ((px - cx) ** 2 + (py - cy) ** 2) * weight;
      }
      return { x: x / energy, y: y / energy, spread: Math.sqrt(spread / energy), energy };
    }
    const origins = [
      { x: 0.29, y: 0.19 },
      { x: -0.29, y: -0.19 },
      { x: 0.07, y: -0.12 },
    ];
    const samples = origins.map((origin) => ({
      origin,
      early: weighted(origin, 0.045),
      expanded: weighted(origin, 0.2),
    }));
    review.freeze(0.43, { origin: undefined, velocity: 22, angle: Math.PI });
    return samples;
  });
  for (const { origin, early, expanded } of radial) {
    const expectedX = 200 + origin.x * 272;
    assert.ok(
      Math.abs(early.x - expectedX) < 25,
      'The ripple starts at the supplied arbitrary contact',
    );
    assert.ok(
      expanded.spread > early.spread * 1.5 && expanded.energy > early.energy,
      'The contact ripple expands radially through the body',
    );
  }
  const borderAlpha = await page.evaluate(() => {
    const review = window.pickupReview;
    let maximum = 0;
    for (const angle of [0, Math.PI / 2, -Math.PI / 4])
      for (const variation of [0.05, 0.25, 0.5, 0.75, 0.95])
        for (const progress of [0.25, 0.4, 0.55]) {
          review.freeze(progress, { color: '#349dff', angle, velocity: 64 });
          const state = review.effect.captureState();
          state[0].variation = variation;
          review.effect.restoreState(state);
          const { data, width, height } = review.bodyPixels();
          for (let x = 0; x < width; x++)
            maximum = Math.max(maximum, data[x * 4 + 3], data[((height - 1) * width + x) * 4 + 3]);
          for (let y = 0; y < height; y++)
            maximum = Math.max(
              maximum,
              data[y * width * 4 + 3],
              data[(y * width + width - 1) * 4 + 3],
            );
        }
    return maximum;
  });
  assert.ok(
    borderAlpha < 5,
    `Displaced silhouettes must fit within their transparent margin: ${borderAlpha}`,
  );
  const variation = await page.evaluate(() => {
    const review = window.pickupReview;
    const ctx = document.querySelector('canvas')!.getContext('2d')!;
    const pixels = () => ctx.getImageData(260, 370, 690, 180).data;
    const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let total = 0;
      for (let i = 0; i < a.length; i += 4)
        total +=
          Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      return total / ((a.length / 4) * 3);
    };
    review.freeze(0.43, { color: '#349dff', angle: Math.PI });
    const saved = review.effect.captureState();
    saved[0].variation = 0.13;
    review.effect.restoreState(saved);
    review.draw();
    const first = pixels();
    review.draw();
    const redrawDifference = difference(first, pixels());
    const next = structuredClone(saved);
    next[0].variation = 0.77;
    review.effect.restoreState(next);
    review.draw();
    const newPatternDifference = difference(first, pixels());
    review.effect.restoreState(saved);
    review.draw();
    const restoreDifference = difference(first, pixels());
    return { newPatternDifference, redrawDifference, restoreDifference };
  });
  assert.ok(
    variation.newPatternDifference > 0.1,
    'Each pickup variation changes the rendered refraction',
  );
  assert.ok(
    variation.redrawDifference < 0.1 && variation.restoreDifference < 0.1,
    'A live or restored pulse keeps its own distortion pattern without random flicker',
  );
  await page.locator('#hex').fill('#ff6b19');
  await page.locator('#side').click();
  const customInput = await page.evaluate(() => window.pickupReview.effect.active.at(-1));
  assert.ok(customInput);
  assert.deepEqual(customInput.color, [1, 107 / 255, 25 / 255]);
  assert.equal(customInput.angle, -Math.PI / 2, 'direction buttons retain the chosen hex color');
  const customColors = await page.evaluate(() => {
    return (
      ['#ff6b19', '#e6248a', '#8db53f', '#4f7899', '#F1D498', '#000000', '#ffffff'] as const
    ).map((color) => {
      window.pickupReview.freeze(0.43, { color, angle: Math.PI });
      const pixels = window.pickupReview.bodyPixels().data;
      const mean = [0, 0, 0];
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 200) continue;
        count++;
        for (let channel = 0; channel < 3; channel++) mean[channel] += pixels[i + channel];
      }
      return { color, mean: mean.map((sum) => sum / count) };
    });
  });
  const [orange, pink, green, mutedBlue, pastel, black, white] = customColors.map(
    ({ mean }) => mean,
  );
  assert.ok(orange[0] > orange[1] + 15 && orange[1] > orange[2] + 15);
  assert.ok(pink[0] > pink[2] + 10 && pink[2] > pink[1] + 10);
  assert.ok(green[1] > green[0] + 10 && green[1] > green[2] + 20);
  assert.ok(mutedBlue[2] > mutedBlue[0] + 5);
  assert.ok(pastel[0] > pastel[2] + 10);
  assert.ok(white.reduce((a, b) => a + b, 0) > black.reduce((a, b) => a + b, 0) + 150);
  const floating = await page.evaluate(async () => {
    const review = window.pickupReview;
    review.freeze(0, { color: '#349dff', angle: Math.PI, origin: undefined, velocity: 22 });
    const ctx = document.querySelector('canvas')!.getContext('2d')!;
    const before = ctx.getImageData(150, 220, 950, 520).data;
    review.effect.reset();
    review.trigger();
    await new Promise((resolve) => setTimeout(resolve, 480));
    const after = ctx.getImageData(150, 220, 950, 520).data;
    let visiblePixels = 0;
    for (let i = 0; i < after.length; i += 4)
      if (after[i + 2] - before[i + 2] > 35 && after[i + 2] - after[i] > 20) visiblePixels++;
    return {
      visiblePixels,
      bodyPulses: review.effect.active.length,
      particles: review.particles.count,
    };
  });
  assert.equal(
    floating.bodyPulses,
    0,
    'the surface pulse has released before checking floating particles',
  );
  assert.ok(
    floating.visiblePixels > 10 && floating.particles >= 2,
    'small world-space particles remain visible after the surface pulse fades',
  );
  await page.screenshot({ path: '/tmp/pickup-floating-webgl2.png' });
  const perf = await page.evaluate(async () => {
    const intervals: number[] = [];
    let last = 0;
    window.__driveDrawCounts = {};
    window.pickupReview.freeze(0.43, { color: '#349dff', angle: Math.PI });
    window.pickupReview.effect.trigger({ color: '#b86cff', angle: Math.PI / 2, velocity: 28 });
    window.pickupReview.effect.step(0.055);
    window.pickupReview.effect.trigger({ color: '#37e6dc', angle: -Math.PI / 4, velocity: 28 });
    window.pickupReview.effect.step(0.045);
    await new Promise<void>((resolve) => {
      let count = 0;
      function tick(now: number) {
        if (last && count > 60) intervals.push(now - last);
        last = now;
        if (++count < 301) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
    intervals.sort((a, b) => a - b);
    const draw = window.pickupReview.samples.slice(-400).sort((a, b) => a - b);
    const beforeIdle = window.__driveDrawCounts['pickup shader passes'];
    window.pickupReview.effect.reset();
    window.pickupReview.draw();
    const idlePasses = window.__driveDrawCounts['pickup shader passes'] - beforeIdle;
    return {
      idlePasses,
      fps: 1000 / (intervals.reduce((a, b) => a + b, 0) / intervals.length),
      p95FrameMs: intervals[Math.floor(intervals.length * 0.95)],
      p95SubmitMs: draw[Math.floor(draw.length * 0.95)],
      counts: window.__driveDrawCounts,
    };
  });
  assert.equal(perf.idlePasses, 0, 'expired pickups submit no shader passes');
  console.log(
    JSON.stringify({
      backend: 'webgl2',
      directional,
      silhouette,
      radial,
      borderAlpha,
      variation,
      customColors,
      floating,
      perf,
      errors,
    }),
  );
  assert.deepEqual(errors, []);
  assert.ok(
    perf.fps >= 57 && perf.p95FrameMs < 22,
    `Missed 60 fps frame budget: ${perf.p95FrameMs} ms`,
  );
  await drivingReview(page);
  assert.deepEqual(errors, []);
  await page.close();
} finally {
  await browser.close();
  await fixtures.close();
}

async function drivingReview(page: Page) {
  await page.evaluate(async (moduleRoot) => {
    window.pickupReview.stop();
    document.body.replaceChildren();
    // The material preview styles every canvas; GPU overlays must stay transparent in gameplay.
    document.head.querySelectorAll('style').forEach((style) => style.remove());
    document.body.style.cssText = 'margin:0;background:#17232d';
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
    const spawn = document.createElement('div');
    spawn.style.cssText = 'position:fixed;left:300px;top:424px;width:1px;height:1px';
    const pickup = document.createElement('span');
    pickup.id = 'pickup';
    pickup.setAttribute('data-jr-trigger', 'pickup');
    pickup.setAttribute('data-jr-pickup-effect-color', '#349dff');
    pickup.setAttribute('data-jr-points', '25');
    pickup.style.cssText =
      'position:fixed;left:628px;top:403px;width:44px;height:44px;border-radius:50%;background:#349dff';
    document.body.append(canvas, spawn, pickup);
    const { BrowserSession } = await import(
      `${moduleRoot}/packages/browser/src/session/browser-session.ts`
    );
    const state = {} as Window['driveReview'];
    document.addEventListener('joyride:trigger:qualify', () => {
      state.collected = structuredClone(state.world.primaryVehicle.pickupEffect.active);
    });
    const session = new BrowserSession(canvas, {
      overlay: true,
      spawnTarget: { current: spawn },
      audioEnabled: false,
      masterVolume: 0,
      initialAngle: 0,
      quality: 'medium',
      onReady: (world: Window['driveReview']['world']) => {
        state.world = world;
      },
    });
    state.session = session;
    window.driveReview = state;
  }, `/@fs${root}`);
  await page.waitForFunction(() => !!window.driveReview.world);
  await page.evaluate(() => {
    window.__driveDrawCounts = {};
    window.driveReview.session.update({ automatedInput: { throttle: 1, steer: 0, action: false } });
  });
  await page.waitForFunction(() => window.driveReview.collected?.length === 1, { timeout: 10000 });
  const collection = await page.evaluate(() => ({
    pulse: window.driveReview.collected,
    hidden: document.querySelector<HTMLElement>('#pickup')!.style.visibility,
    points: window.driveReview.world.points,
    totalPoints: window.driveReview.world.totalPoints,
    feedbackBytes:
      window.driveReview.world.renderer.managedMemoryGroups.find(
        (group) => group.label === 'Points',
      )?.bytes ?? 0,
  }));
  assert.equal(collection.hidden, 'hidden');
  assert.equal(collection.points, 25, 'a collected pickup awards the shared world score');
  assert.equal(collection.totalPoints, 25, 'pickups contribute to the available scene points');
  assert.ok(collection.feedbackBytes > 0, 'Pickup rewards create floating points feedback');
  assert.ok(collection.pulse?.length);
  assert.ok(
    Math.abs(Math.abs(collection.pulse[0].angle) - Math.PI) < 0.05,
    'forward collection enters at the nose',
  );
  assert.ok(
    await page.evaluate(() => (window.__driveDrawCounts?.['pickup shader passes'] ?? 0) > 0),
  );
  await page.waitForTimeout(180);
  await page.screenshot({ path: '/tmp/pickup-driving.png' });
  const perf = await page.evaluate(async () => {
    const state = window.driveReview;
    state.session.update({ automatedInput: { throttle: 1, steer: 0.7, action: false } });
    const intervals: number[] = [];
    let last = 0;
    let pickupMotes = 0;
    await new Promise<void>((resolve) => {
      let count = 0;
      function tick(now: number) {
        if (last && count > 60) intervals.push(now - last);
        const bytes =
          state.world.renderer.managedMemoryGroups.find((group) => group.label === 'Sparks')
            ?.bytes ?? 0;
        pickupMotes = Math.max(pickupMotes, bytes / 112);
        last = now;
        if (count % 8 === 0)
          state.world.primaryVehicle.pickupEffect.trigger({
            color: (['#349dff', '#b86cff', '#37e6dc'] as const)[(count / 8) % 3],
            angle: count * 0.2,
            velocity: 25,
          });
        if (++count < 301) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
    intervals.sort((a, b) => a - b);
    const effect = state.world.primaryVehicle.pickupEffect;
    const saved = state.session.handle.saveState();
    if (!saved) throw new Error('Checkpoint unavailable');
    const original = effect.captureState();
    const originalPoints = state.world.points;
    state.world.awardPoints({ x: 650, y: 425 }, 7);
    state.session.handle.clearEffects();
    const cleared = effect.active.length === 0;
    state.session.handle.restoreState(saved);
    const restored =
      JSON.stringify(effect.active) === JSON.stringify(original) &&
      state.world.points === originalPoints;
    saved.dispose();
    state.session.handle.reset();
    const reset = effect.active.length === 0 && state.world.points === 0;
    state.session.dispose();
    return {
      fps: 1000 / (intervals.reduce((a, b) => a + b, 0) / intervals.length),
      p95FrameMs: intervals[Math.floor(intervals.length * 0.95)],
      counts: window.__driveDrawCounts,
      cleared,
      restored,
      reset,
      pickupMotes,
    };
  });
  console.log(JSON.stringify({ scene: 'live driving with rapid pickups', perf }));
  assert.ok(perf.cleared && perf.restored && perf.reset);
  assert.ok(perf.pickupMotes >= 20, 'Live pickups emit world-space GPU particles');
  assert.ok(
    perf.fps >= 57 && perf.p95FrameMs < 22,
    `Missed driving frame budget: ${perf.p95FrameMs} ms`,
  );
}
