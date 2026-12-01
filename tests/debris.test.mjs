import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('debris regressions', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { createCanvas } = require('@napi-rs/canvas');
  {
    const [{ Debris, debrisKinds, debrisAnchors, validateDebrisOptions }, { drawDebris }] =
      await Promise.all([
        import('../packages/engine/src/effects/debris.ts'),
        import('../packages/engine/src/rendering/debris/debris-painter.ts'),
      ]);
    const bounds = { x: 100, y: 200, width: 80, height: 40 };
    const snapshot = (debris) => structuredClone(debris.particles);
    const zeroWind = { x: 0, y: 0 };
    const make = (options = {}) => {
      const debris = new Debris();
      const handle = debris.scatter(bounds, { seed: 73, wind: zeroWind, ...options });
      return { debris, handle };
    };
    const { debris: first } = make({ amount: 50 });
    assert.equal(first.count, 50);
    assert.deepEqual(
      new Set(first.particles.map((p) => p.kind)),
      new Set(debrisKinds),
      'default kinds include paper and leaves',
    );
    assert.deepEqual(
      snapshot(first),
      snapshot(make({ amount: 50 }).debris),
      'the same seed produces the same starting scene',
    );
    assert.notDeepEqual(
      snapshot(first),
      snapshot(make({ amount: 50, seed: 74 }).debris),
      'another seed changes placements and material details',
    );
    assert(
      first.particles.every(
        (p) => Number.isFinite(p.size) && p.size > 0 && p.z === 0 && p.opacity > 0,
      ),
      'pieces begin grounded with valid visual properties',
    );
    const positions = {
      center: [140, 220],
      top: [140, 200],
      'top-right': [180, 200],
      right: [180, 220],
      'bottom-right': [180, 240],
      bottom: [140, 240],
      'bottom-left': [100, 240],
      left: [100, 220],
      'top-left': [100, 200],
    };
    for (const anchor of debrisAnchors) {
      const { debris } = make({ amount: 20, anchor, spread: 0 });
      for (const p of debris.particles) {
        if (anchor === 'fill')
          assert(
            p.x >= 100 && p.x <= 180 && p.y >= 200 && p.y <= 240,
            'fill remains inside source bounds',
          );
        else
          assert.deepEqual(
            [p.x, p.y],
            positions[anchor],
            `${anchor} resolves to the authored element anchor`,
          );
      }
    }
    const scattered = make({ amount: 100, anchor: 'top', spread: 35 }).debris;
    assert(
      scattered.particles.every((p) => Math.hypot(p.x - 140, p.y - 200) <= 35.00001),
      'spread is a bounded radius around the anchor',
    );
    for (const options of [
      { amount: -1 },
      { amount: 1.5 },
      { amount: 601 },
      { spread: -1 },
      { seed: 2.5 },
      { kinds: [] },
      { kinds: ['confetti'] },
      { anchor: 'nowhere' },
      { wind: { x: NaN, y: 0 } },
      { wind: { x: 501, y: 0 } },
      { color: 'not-a-color' },
      { kinds: ['dust'] },
      { kinds: ['trash'] },
      { kinds: ['crumpled-paper'] },
      { glint: 0.5 },
      { extra: true },
    ])
      assert.throws(
        () => validateDebrisOptions(options),
        RangeError,
        'invalid declarations fail before creating a source',
      );
    assert.throws(() => first.scatter({ x: 0, y: 0, width: -1, height: 1 }), RangeError);
    assert.throws(() => first.scatter({ x: Infinity, y: 0, width: 1, height: 1 }), RangeError);
    // Shared fixed substeps make visual physics independent of the caller's display cadence.
    const a = make({ amount: 25 }),
      b = make({ amount: 25 });
    a.handle.gust({ x: 260, y: -50 });
    b.handle.gust({ x: 260, y: -50 });
    for (let frame = 0; frame < 120; frame++) {
      a.debris.step(1 / 30);
      for (let substep = 0; substep < 4; substep++) b.debris.step(1 / 120);
    }
    const fields = [
      'x',
      'y',
      'z',
      'vx',
      'vy',
      'vz',
      'angle',
      'spin',
      'tilt',
      'fold',
      'curlX',
      'curlY',
      'twist',
      'curlVelocityX',
      'curlVelocityY',
      'twistVelocity',
      'age',
    ];
    a.debris.particles.forEach((p, i) =>
      fields.forEach((key) =>
        assert(
          Math.abs(p[key] - b.debris.particles[i][key]) < 1e-9,
          `time subdivision preserves ${key}`,
        ),
      ),
    );
    const still = make({ amount: 25 }).debris;
    const resting = snapshot(still);
    for (let frame = 0; frame < 300; frame++) still.step(1 / 60);
    still.particles.forEach((p, i) =>
      assert.deepEqual(
        [p.x, p.y, p.z],
        [resting[i].x, resting[i].y, 0],
        'quiet air does not turn litter into perpetual confetti',
      ),
    );
    const wake = new Debris();
    wake.scatter(
      { x: 0, y: 0, width: 0, height: 0 },
      { amount: 5, kinds: debrisKinds, spread: 0, wind: zeroWind, seed: 1 },
    );
    const maxHeight = Object.fromEntries(debrisKinds.map((kind) => [kind, 0]));
    const initialWake = snapshot(wake);
    for (let frame = 0; frame < 600; frame++) {
      const seconds = frame / 60;
      const vehicles =
        seconds < 2
          ? [{ x: -300 + 400 * seconds, y: 20, vx: 400, vy: 0, angle: 0, length: 110, width: 45 }]
          : [];
      wake.step(1 / 60, vehicles);
      for (const p of wake.particles) maxHeight[p.kind] = Math.max(maxHeight[p.kind], p.z);
    }
    assert(maxHeight.paper > 8, 'a passing car lifts a sheet visibly');
    assert(maxHeight.leaf > 3, 'leaves leave the ground in the same wake');
    assert(
      wake.particles.every((p) => p.z === 0 && p.vz === 0),
      'all materials return to the ground after the car passes',
    );
    assert(
      wake.particles.some(
        (p, i) => Math.hypot(p.x - initialWake[i].x, p.y - initialWake[i].y) > 20,
      ),
      'the wake displaces litter instead of only animating it in place',
    );
    const landing = make({ amount: 1, kinds: ['paper'] }).debris;
    landing.particles[0].tilt = 7;
    for (let frame = 0; frame < 60; frame++) landing.step(1 / 60);
    assert(
      Math.abs(landing.particles[0].tilt - Math.PI * 2) < 0.001,
      'landing settles to the nearest flat side rather than unwinding previous flips',
    );
    const wall = { x: 1, y: 10, width: 30, height: 20 };
    const ground = make({ amount: 1, kinds: ['leaf'] }).debris;
    Object.assign(ground.particles[0], { x: 0, y: 20, vx: 120, vy: 0 });
    ground.step(1 / 60, [], undefined, [wall]);
    assert(ground.particles[0].x < wall.x, 'ground pieces cannot move into a solid wall');
    assert(ground.particles[0].vx < 0, 'wall contact deflects ground motion');
    const flying = make({ amount: 1, kinds: ['paper'] }).debris;
    Object.assign(flying.particles[0], { x: 0, y: 20, z: 20, vx: 120, vy: 0 });
    flying.step(1 / 60, [], undefined, [wall]);
    assert(flying.particles[0].x > 1, 'lofted litter can pass over low surface geometry');
    const owned = make({ amount: 25 });
    const initialOwned = snapshot(owned.debris);
    owned.handle.gust({ x: 300, y: -65 });
    assert.throws(() => owned.handle.gust({ x: Infinity, y: 0 }), RangeError);
    for (let frame = 0; frame < 45; frame++) owned.debris.step(1 / 60);
    const checkpoint = owned.debris.captureState(),
      savedParticles = snapshot(owned.debris);
    for (let frame = 0; frame < 45; frame++) owned.debris.step(1 / 60);
    owned.debris.restoreState(checkpoint);
    assert.deepEqual(
      snapshot(owned.debris),
      savedParticles,
      'checkpoints restore particle pose, velocity, fold and wake state',
    );
    owned.handle.reset();
    assert.deepEqual(
      snapshot(owned.debris),
      initialOwned,
      'source reset restores the seeded initial scene',
    );
    owned.handle.dispose();
    owned.handle.dispose();
    assert.equal(owned.debris.count, 0, 'source disposal is idempotent');
    const capped = new Debris();
    const sources = Array.from({ length: 5 }, (_, seed) =>
      capped.scatter(bounds, { amount: 600, seed }),
    );
    assert.equal(capped.count, 3000);
    assert.throws(
      () => capped.scatter(bounds, { amount: 1 }),
      RangeError,
      'scene particle budget is enforced',
    );
    assert.equal(capped.count, 3000, 'an over-budget request leaves the scene intact');
    sources[0].dispose();
    assert.equal(capped.count, 2400);
    capped.clear();
    assert.equal(capped.count, 0);
    const visual = (kind, overrides = {}) => ({
      kind,
      x: 50,
      y: 50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      angle: 0.3,
      spin: 0,
      tilt: 0,
      fold: 0.2,
      curlX: 0.6,
      curlY: 0.3,
      twist: 0.1,
      curlVelocityX: 0,
      curlVelocityY: 0,
      twistVelocity: 0,
      size: 18,
      seed: 7,
      color: kind === 'leaf' ? '#85774a' : '#ded9c8',
      age: 1,
      opacity: 1,
      ...overrides,
    });
    const { paperVertex } = await import('../packages/engine/src/rendering/debris/debris-paper.ts');
    const curled = visual('paper', { tilt: 0, curlX: 3.1, curlY: 1.3, twist: 0.9 });
    const vertices = [-0.5, -0.25, 0, 0.25, 0.5].map((u) => paperVertex(curled, u, 0));
    assert(
      vertices[0].z > vertices[2].z + 1 && vertices[4].z > vertices[2].z + 1,
      'both paper edges rise independently around the center without rotating the sheet',
    );
    const edge = paperVertex(curled, 0.5, 0),
      inside = paperVertex(curled, 0.45, 0);
    assert(edge.x < inside.x, 'the sheet edge can curl back over itself');
    assert.notEqual(
      paperVertex(curled, 0.4, -0.4).z,
      paperVertex(curled, 0.4, 0.4).z,
      'torsion lifts the two corners by different amounts',
    );
    const flexing = make({ amount: 1, kinds: ['paper'] });
    const beforeCurl = flexing.debris.particles[0].curlX;
    flexing.handle.gust({ x: 260, y: 90 });
    for (let i = 0; i < 30; i++) flexing.debris.step(1 / 120);
    const flex = flexing.debris.particles[0];
    assert(flex.curlX > beforeCurl + 0.3, 'air pressure bends the sheet, beyond whole-body tumble');
    assert(Math.abs(flex.curlX - flex.curlY) > 0.1, 'the two bending axes respond independently');
    for (let i = 0; i < 1800; i++) flexing.debris.step(1 / 120);
    assert(
      Math.abs(flex.curlX - beforeCurl) < 0.02 && Math.abs(flex.curlVelocityX) < 0.03,
      'elastic curvature settles back to its seeded resting curl after the gust',
    );
    const viewport = { x: 0, y: 0, width: 100, height: 100 };
    const render = (particles, ratio = 1, dark = false, layer) => {
      const canvas = createCanvas(100 * ratio, 100 * ratio),
        ctx = canvas.getContext('2d');
      ctx.scale(ratio, ratio);
      if (layer) drawDebris(ctx, particles, viewport, dark, layer);
      else for (const pass of ['ground', 'air']) drawDebris(ctx, particles, viewport, dark, pass);
      return canvas;
    };
    const pixels = (canvas) =>
      canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const maxAlpha = (canvas) => {
      const data = pixels(canvas);
      let max = 0;
      for (let at = 3; at < data.length; at += 4) max = Math.max(max, data[at]);
      return max;
    };
    const coverage = (canvas) => {
      const data = pixels(canvas);
      let count = 0;
      for (let at = 3; at < data.length; at += 4) if (data[at] > 0) count++;
      return count;
    };
    const alphaBounds = (canvas) => {
      const data = pixels(canvas);
      let minX = canvas.width,
        minY = canvas.height,
        maxX = -1,
        maxY = -1;
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++)
          if (data[(y * canvas.width + x) * 4 + 3] > 4) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
      return [maxX - minX + 1, maxY - minY + 1];
    };
    for (const kind of debrisKinds) {
      const particle = visual(kind);
      const one = render([particle]),
        two = render([particle], 2);
      assert(coverage(one) > 10, `${kind} has visible procedural geometry`);
      assert.deepEqual(
        one.toBuffer('image/png'),
        render([particle]).toBuffer('image/png'),
        `${kind} rendering is seeded and deterministic`,
      );
      const low = alphaBounds(one),
        high = alphaBounds(two);
      low.forEach((length, axis) =>
        assert(
          Math.abs(length - high[axis] / 2) <= 2,
          `${kind} preserves CSS size at retina density`,
        ),
      );
      assert.equal(
        maxAlpha(render([visual(kind, { x: 1000 })])),
        0,
        `${kind} is culled outside the viewport`,
      );
      assert.equal(maxAlpha(render([visual(kind, { opacity: 0 })])), 0, `${kind} honors opacity`);
    }
    const airbornePaper = visual('paper', { z: 30, tilt: 0.5, fold: 0.5 });
    assert(
      maxAlpha(render([airbornePaper], 2, false, 'ground')) < 90,
      'airborne ground pass contains only its detached shadow',
    );
    assert(
      maxAlpha(render([airbornePaper], 2, false, 'air')) > 150,
      'air pass contains the folded sheet',
    );
    assert.equal(
      maxAlpha(render([visual('paper')], 2, false, 'air')),
      0,
      'landed debris never draws above the car',
    );
    assert.notDeepEqual(
      render([visual('paper', { tilt: 0.2 })]).toBuffer('image/png'),
      render([visual('paper', { tilt: 1.5 })]).toBuffer('image/png'),
      'flip phase changes top-down paper projection',
    );
    const context = createCanvas(200, 200).getContext('2d');
    context.scale(2, 2);
    context.globalAlpha = 0.37;
    context.fillStyle = '#f00';
    const transform = context.getTransform(),
      callerOpacity = context.globalAlpha;
    drawDebris(context, [visual('leaf'), airbornePaper], viewport, false, 'ground');
    drawDebris(context, [visual('leaf'), airbornePaper], viewport, false, 'air');
    assert(Math.abs(context.globalAlpha - callerOpacity) < 1e-9, 'painter restores caller opacity');
    assert.deepEqual(context.getTransform(), transform, 'painter restores caller projection');
    // @napi's fillStyle getter retains the last assigned string across restore; actual paint state is correct.
    context.fillRect(0, 0, 1, 1);
    const restoredInk = context.getImageData(0, 0, 1, 1).data;
    assert.deepEqual(
      [...restoredInk.slice(0, 3)],
      [255, 0, 0],
      'painter restores caller material state',
    );
    // Browser-style settled sprites are bounded, reused and retired only after leaving the working set.
    const previousOffscreen = globalThis.OffscreenCanvas;
    let allocations = 0,
      allocatedBytes = 0,
      closedSprites = 0;
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(width, height) {
          const sprite = createCanvas(width, height);
          const bytes = width * height * 4;
          allocations++;
          allocatedBytes += bytes;
          sprite.transferToImageBitmap = () => sprite;
          sprite.close = () => {
            closedSprites++;
            allocatedBytes -= bytes;
          };
          return sprite;
        }
      },
    );
    try {
      const crowded = Array.from({ length: 200 }, (_, i) =>
        visual('paper', { color: `#${(0x779900 + i).toString(16)}` }),
      );
      render(crowded, 4);
      assert(allocations > 0 && allocations <= 128, 'settled sprites obey the count budget');
      assert(allocatedBytes <= 8 * 1024 * 1024, 'settled sprites obey their retina memory budget');
      const firstAllocations = allocations;
      render(crowded, 4);
      assert.equal(
        allocations,
        firstAllocations,
        'an oversized visible working set does not churn sprite allocations every frame',
      );
      for (let frame = 0; frame < 125; frame++) render([], 1);
      render([visual('paper', { color: '#bb00ff' })], 4);
      assert(
        allocations > firstAllocations && closedSprites > 0,
        'stale GPU images are released before new sprites enter the cache',
      );
      assert(allocatedBytes <= 8 * 1024 * 1024);
    } finally {
      if (previousOffscreen === undefined) delete globalThis.OffscreenCanvas;
      else vi.stubGlobal('OffscreenCanvas', previousOffscreen);
    }
    console.log(
      'Debris passed: seeded anchors and scatter, paper and leaves, cadence independence, rest/wake/lift/settle and flip landing, ground walls, source ownership, checkpoints, scene budgets, procedural curls, ground/air layers, DPR, culling and Canvas state isolation.',
    );
  }
});
