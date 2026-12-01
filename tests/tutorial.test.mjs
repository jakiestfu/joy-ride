import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('tutorial regressions', async () => {
  {
    const { Tutorial, holdFor, until, sequence } =
      await import('../packages/engine/src/tutorial/tutorial.ts');
    const { CanvasScene } = await import('../packages/engine/src/game/canvas/canvas-scene.ts');
    const { placeTutorialCallout } =
      await import('../packages/engine/src/tutorial/tutorial-callout.ts');
    const viewport = { width: 1280, height: 720 };
    const { TutorialGround } = await import('../packages/engine/src/tutorial/tutorial-ground.ts');
    const { GroundLighting, projectedShadow, drawSunShadows } =
      await import('../packages/engine/src/rendering/vehicle/vehicle-shadow.ts');
    const shadowBlock = {
      heightM: 2,
      vertices: [
        { x: 160, y: 80 },
        { x: 180, y: 80 },
        { x: 180, y: 100 },
        { x: 160, y: 100 },
      ],
    };
    const lampLight = { point: { x: 100, y: 90 }, radius: 300, heightM: 6 };
    assert.ok(
      projectedShadow(lampLight, shadowBlock).some((p) => p.x >= 220),
      'raised objects cast shadows away from a light',
    );
    assert.ok(
      projectedShadow({ ...lampLight, point: { x: 240, y: 90 } }, shadowBlock).some(
        (p) => p.x <= 120,
      ),
      'moving the light reverses the shadow',
    );
    assert.deepEqual(
      projectedShadow(lampLight, { ...shadowBlock, heightM: 0 }),
      [],
      'flat ground paint never casts a raised shadow',
    );
    const reading = placeTutorialCallout({ x: 320, y: 360 }, viewport, 240, 'split');
    const driving = placeTutorialCallout({ x: 50, y: 600 }, viewport, 240, 'split');
    assert.deepEqual(driving, reading, 'split instructions stay fixed while the car moves');
    assert.equal(
      reading.left + reading.width / 2,
      viewport.width * 0.75,
      'content is centered in the right half',
    );
    assert.equal(
      reading.top + reading.height / 2,
      viewport.height / 2,
      'content is vertically centered',
    );
    const first = placeTutorialCallout({ x: 400, y: 360 }, viewport, 240);
    const moved = placeTutorialCallout({ x: 450, y: 400 }, viewport, 240);
    assert.equal(moved.left - first.left, 50, 'callout follows horizontal vehicle motion');
    assert.equal(moved.top - first.top, 40, 'callout follows vertical vehicle motion');
    for (const car of [
      { x: 20, y: 20 },
      { x: 1250, y: 700 },
      { x: 195, y: 380 },
    ]) {
      const screen = car.x === 195 ? { width: 390, height: 500 } : viewport;
      const layout = placeTutorialCallout(car, screen, 240);
      assert.ok(layout.left >= 16 && layout.left + layout.width <= screen.width - 16);
      assert.ok(layout.top >= 16 && layout.top + layout.height <= screen.height - 16);
      assert.ok(
        layout.controlsTop > layout.top && layout.controlsTop + 32 < layout.top + layout.height,
      );
    }
    const settle = async () => {
      for (let i = 0; i < 12; i++) await Promise.resolve();
    };
    const advance = async (tutorial, seconds = 0.5) => {
      tutorial.update(seconds);
      await settle();
      tutorial.update(seconds);
      await settle();
    };
    const visits = [],
      cleanups = [],
      context = { held: false, value: 0 };
    let completed = 0;
    const tutorial = new Tutorial({
      context,
      fadeSeconds: 0.1,
      onBeforeStep: (ctx, visit) => {
        ctx.value = 0;
        visits.push(visit.index);
        return () => cleanups.push(visit.index);
      },
      onComplete: () => completed++,
      steps: [
        { id: 'intro', title: 'Intro', body: 'Continue' },
        { id: 'hold', title: 'Hold', body: 'Do it', action: holdFor('Hold', 2, (ctx) => ctx.held) },
        {
          id: 'custom',
          title: 'Custom',
          body: 'Value',
          action: until('Reach 4', (ctx) => ctx.value / 4),
        },
        { id: 'timed', title: 'Timed', body: 'Wait', duration: 1 },
      ],
    });
    tutorial.start();
    await advance(tutorial);
    assert.equal(tutorial.snapshot.phase, 'active');
    tutorial.update(20);
    assert.equal(tutorial.snapshot.index, 0, 'text-only steps never auto-advance');
    tutorial.continue();
    await advance(tutorial);
    await advance(tutorial);
    assert.deepEqual(visits, [0, 1]);
    assert.deepEqual(cleanups, [0]);
    tutorial.update(1);
    assert.equal(tutorial.snapshot.progress, 0, 'idle time is not action time');
    context.held = true;
    tutorial.update(1);
    assert.equal(tutorial.snapshot.progress, 0.5);
    context.held = false;
    tutorial.update(3);
    assert.equal(tutorial.snapshot.progress, 0.5);
    tutorial.goTo(1);
    await advance(tutorial);
    assert.equal(tutorial.snapshot.progress, 0, 'seeking recreates the evaluator');
    context.held = true;
    tutorial.update(2);
    assert.equal(tutorial.snapshot.phase, 'completed');
    tutorial.update(30);
    assert.equal(tutorial.snapshot.phase, 'completed', 'a completed goal waits for Continue');
    assert.equal(tutorial.snapshot.index, 1, 'completed goals never advance on a timer');
    assert.equal(tutorial.snapshot.progress, 1, 'completion remains latched');
    assert.deepEqual(cleanups, [0, 1], 'completed scene stays alive until Continue');
    tutorial.skip();
    assert.equal(tutorial.snapshot.phase, 'completed', 'Skip cannot overwrite a completed goal');
    tutorial.continue();
    await advance(tutorial);
    await advance(tutorial);
    context.value = 2;
    tutorial.update(0.1);
    assert.equal(tutorial.snapshot.progress, 0.5);
    tutorial.continue();
    assert.equal(
      tutorial.snapshot.phase,
      'active',
      'actions cannot be continued without success or Skip',
    );
    tutorial.skip();
    await advance(tutorial);
    await advance(tutorial);
    assert.equal(tutorial.snapshot.results[2], 'skipped');
    tutorial.update(1);
    assert.equal(tutorial.snapshot.phase, 'completed', 'timed goals also wait for Continue');
    tutorial.update(10);
    assert.equal(completed, 0, 'completion callback waits for the final Continue');
    tutorial.continue();
    await advance(tutorial);
    assert.equal(tutorial.snapshot.phase, 'complete');
    assert.equal(completed, 1);
    tutorial.update(10);
    assert.equal(completed, 1);
    tutorial.restart();
    await advance(tutorial);
    assert.deepEqual(tutorial.snapshot.results, ['pending', 'pending', 'pending', 'pending']);
    tutorial.dispose();
    tutorial.dispose();
    assert.equal(tutorial.snapshot.phase, 'disposed');
    assert.throws(() => new Tutorial({ context, steps: [] }));
    assert.throws(() => new Tutorial({ context, steps: [{ id: 'x' }, { id: 'x' }] }));
    const skipText = new Tutorial({
      context,
      steps: [
        { id: 'intro', title: 'Intro', body: 'Read this' },
        { id: 'end', title: 'End', body: 'Read this too' },
      ],
    });
    skipText.start();
    await advance(skipText);
    skipText.skip();
    await advance(skipText);
    assert.equal(skipText.snapshot.index, 1, 'text-only steps can be skipped');
    assert.equal(skipText.snapshot.results[0], 'skipped', 'skipping never claims completion');
    skipText.skip();
    assert.equal(skipText.snapshot.phase, 'complete', 'the final text step can be skipped');
    assert.deepEqual(skipText.snapshot.results, ['skipped', 'skipped']);
    skipText.dispose();
    let finalCompletions = 0;
    const finalGoal = new Tutorial({
      context,
      steps: [{ id: 'only', title: 'Goal', body: '', action: until('Done', () => true) }],
      onComplete: () => finalCompletions++,
    });
    finalGoal.start();
    await advance(finalGoal);
    finalGoal.update(1);
    assert.equal(finalGoal.snapshot.phase, 'completed');
    finalGoal.update(100);
    assert.equal(finalCompletions, 0, 'the last action does not close the tutorial automatically');
    finalGoal.continue();
    assert.equal(finalGoal.snapshot.phase, 'complete');
    finalGoal.continue();
    finalGoal.update(1);
    assert.equal(finalCompletions, 1, 'repeated Continue cannot finish twice');
    finalGoal.dispose();
    const continuous = holdFor('Continuous', 1, (ctx) => ctx.held, { continuous: true }).create(
      context,
    );
    context.held = true;
    continuous(0.5);
    context.held = false;
    assert.equal(continuous(1), 0);
    let rejectOld,
      cleanedOld = 0;
    const asynchronous = new Tutorial({
      context,
      steps: [
        {
          id: 'slow',
          title: '',
          body: '',
          onBeforeStep: () =>
            new Promise((_resolve, reject) => {
              rejectOld = reject;
            }),
        },
        { id: 'fast', title: '', body: '', onBeforeStep: () => () => cleanedOld++ },
      ],
    });
    asynchronous.start();
    asynchronous.update(1);
    await settle();
    assert.equal(asynchronous.snapshot.phase, 'preparing');
    asynchronous.goTo(1);
    await advance(asynchronous);
    rejectOld(Error('obsolete request'));
    await settle();
    assert.equal(
      asynchronous.snapshot.phase,
      'active',
      'a canceled setup rejection cannot break a later step',
    );
    asynchronous.dispose();
    assert.equal(cleanedOld, 1);
    let resolveLate,
      lateCleanup = 0;
    const late = new Tutorial({
      context,
      steps: [
        {
          id: 'late',
          title: '',
          body: '',
          onBeforeStep: () =>
            new Promise((resolve) => {
              resolveLate = resolve;
            }),
        },
      ],
    });
    late.start();
    late.update(1);
    await settle();
    late.dispose();
    resolveLate(() => lateCleanup++);
    await settle();
    assert.equal(lateCleanup, 1, 'resources returned after disposal are still released');
    const failed = new Tutorial({
      context,
      steps: [
        {
          id: 'fail',
          title: '',
          body: '',
          onBeforeStep: () => {
            throw Error('setup failed');
          },
        },
      ],
    });
    failed.start();
    failed.update(1);
    await settle();
    assert.equal(failed.snapshot.phase, 'error');
    assert.equal(failed.snapshot.error, 'setup failed');
    failed.dispose();
    // Sequence stages are lazy and latched, so distance/timing begins at that stage.
    const stagedContext = { value: 0 };
    let created = 0;
    const staged = sequence('Two stages', [
      until('First', (ctx) => ctx.value >= 1),
      {
        label: 'Second',
        create(ctx) {
          created++;
          const start = ctx.value;
          return () => (ctx.value - start) / 2;
        },
      },
    ]);
    const stagedEvaluation = staged.create(stagedContext);
    assert.equal(created, 0);
    assert.equal(stagedEvaluation(1), 0);
    stagedContext.value = 1;
    assert.equal(stagedEvaluation(1), 0.5);
    assert.equal(created, 1);
    stagedContext.value = 0;
    assert.equal(stagedEvaluation(1), 0.5, 'completed stages never regress');
    stagedContext.value = 3;
    assert.equal(stagedEvaluation(1), 1);
    assert.equal(stagedEvaluation(1), 1, 'completed sequences remain stable');
    assert.deepEqual(staged.stages, ['First', 'Second']);
    assert.throws(() => sequence('Empty', []));
    assert.throws(() => sequence('Invalid', [until('Bad', () => NaN)]).create({})(1));
    // Keep artwork/fire engine coverage independent of any site page.
    const { joyRideLogo } = await import('../packages/ui/src/brand/logo.ts');
    const scene = new CanvasScene({
      version: 1,
      spawn: { position: { x: 0, y: 0 } },
      objects: [
        {
          id: 'flame-target',
          position: { x: 0, y: 7.5 },
          shape: { type: 'rectangle', width: 14, height: 9 },
          graphic: {
            path: joyRideLogo.path,
            viewBox: [9, 147, 389, 250],
            layers: [
              { path: joyRideLogo.wordmarkPath, color: '#fff' },
              { path: joyRideLogo.crownPath, color: '#dc3027' },
            ],
          },
          burnable: { spreadSeconds: 0.7 },
          points: 0,
        },
      ],
    });
    for (let i = 0; i < 1200 && scene.getObject('flame-target').burnStage !== 'burning'; i++)
      scene.flameContact({ x: 0, y: 0 }, { x: 0, y: -200 }, 15, 1 / 120);
    assert.equal(scene.getObject('flame-target').burnStage, 'burning');
    assert.equal(scene.getObject('flame-target').destroyed, false, 'ignition precedes burnout');
    const previousDocument = globalThis.document,
      previousPath = globalThis.Path2D;
    const require = createRequire(new URL('../package.json', import.meta.url));
    const { createCanvas, Path2D } = require('@napi-rs/canvas');
    try {
      vi.stubGlobal('Path2D', Path2D);
      vi.stubGlobal('document', { createElement: () => createCanvas(96, 96) });
      let mask,
        explosions = 0;
      const renderer = {
        sceneScroll: () => ({ x: -400, y: -400 }),
        viewportSize: () => ({ width: 800, height: 800 }),
        emitCombustibleExplosion() {
          explosions++;
        },
        emitSceneFire: (emission) => {
          mask = emission;
        },
      };
      const drawLogo = (source) => {
        const canvas = createCanvas(800, 800),
          ctx = canvas.getContext('2d');
        source.draw(ctx, { x: -400, y: -400 }, { width: 800, height: 800 });
        return ctx.getImageData(0, 0, 800, 800).data;
      };
      const pristine = drawLogo(new CanvasScene(scene.getDefinition()));
      assert.ok(
        pristine.some(
          (value, i) =>
            i % 4 === 0 &&
            value === 255 &&
            pristine[i + 1] === 255 &&
            pristine[i + 2] === 255 &&
            pristine[i + 3] === 255,
        ),
        'wordmark renders white',
      );
      assert.ok(
        pristine.some(
          (value, i) =>
            i % 4 === 0 &&
            value === 220 &&
            pristine[i + 1] === 48 &&
            pristine[i + 2] === 39 &&
            pristine[i + 3] === 255,
        ),
        'crown renders brand red',
      );
      scene.beginStep(renderer, 1 / 120);
      assert.ok(
        mask.alpha.some((alpha) => alpha === 0) && mask.alpha.some((alpha) => alpha === 255),
        'fire mask follows logo strokes instead of a rectangle',
      );
      assert.equal(mask.pixelWidth, 96, 'logo flames use a detailed silhouette');
      const burning = scene.captureState();
      for (let i = 0; i < 240; i++) scene.beginStep(renderer, 1 / 120);
      const charred = drawLogo(scene);
      assert.ok(
        charred.filter((_, i) => i % 4 === 0).reduce((sum, value) => sum + value, 0) <
          pristine.filter((_, i) => i % 4 === 0).reduce((sum, value) => sum + value, 0) * 0.6,
        'actual logo artwork chars while burning',
      );
      for (let i = 0; i < 360; i++) scene.beginStep(renderer, 1 / 120);
      assert.equal(scene.getObject('flame-target').burnStage, 'burned');
      assert.equal(explosions, 0, 'burnable artwork never emits a combustion explosion');
      assert.equal(
        scene.projectileHit({ x: 0, y: 0 }, { x: 0, y: -400 }, 0),
        null,
        'burned ink leaves no collider',
      );
      assert.ok(
        drawLogo(scene).every((value) => value === 0),
        'burned logo leaves no rectangular debris or other substitute geometry',
      );
      scene.restoreState(burning);
      assert.equal(
        scene.getObject('flame-target').burnStage,
        'burning',
        'replay restores the artwork burn lifecycle',
      );
      assert.ok(
        drawLogo(scene).some((value) => value > 0),
        'replay restores the actual logo artwork',
      );
      let allocated = 0;
      vi.stubGlobal('document', {
        createElement: () => {
          allocated++;
          return createCanvas(1, 1);
        },
      });
      const ground = new TutorialGround();
      for (const theme of ['light', 'dark']) {
        const canvas = createCanvas(720, 480),
          ctx = canvas.getContext('2d');
        ground.draw(ctx, { x: -200, y: -200 }, { width: 720, height: 480 }, theme);
        const pixels = ctx.getImageData(0, 0, 720, 480).data;
        assert.ok(
          pixels.every((v, i) => v === pixels[i % 4]),
          'plain ground has no tile texture or seams',
        );
        assert.ok(
          theme === 'light' ? pixels[0] > 235 : pixels[0] < 30,
          'ground follows light/dark mode',
        );
      }
      const sunlight = createCanvas(400, 200).getContext('2d');
      sunlight.fillStyle = '#808080';
      sunlight.fillRect(0, 0, 400, 200);
      drawSunShadows(sunlight, { x: 0, y: 0 }, [shadowBlock]);
      assert.ok(
        sunlight.getImageData(196, 112, 1, 1).data[0] < 115,
        'daylight projects a directional shadow beyond raised objects',
      );
      const groundLights = new GroundLighting();
      const litPixel = (casters, lights = [lampLight]) => {
        const canvas = createCanvas(400, 200),
          context = canvas.getContext('2d');
        context.fillStyle = '#191817';
        context.fillRect(0, 0, 400, 200);
        groundLights.draw(context, { x: 0, y: 0 }, lights, casters);
        return context.getImageData(190, 90, 1, 1).data[0];
      };
      const unblocked = litPixel([]),
        blocked = litPixel([shadowBlock]);
      const stationaryBlock = { ...shadowBlock, stationary: true };
      const bakedBlock = litPixel([stationaryBlock]);
      const bakedAllocations = allocated;
      assert.equal(
        litPixel([stationaryBlock]),
        bakedBlock,
        'stationary shadow cache preserves rendered occlusion',
      );
      assert.equal(
        allocated,
        bakedAllocations,
        'stationary lamp shadows reuse their bitmap across frames',
      );
      assert.equal(
        litPixel([]),
        unblocked,
        'removing a stationary caster invalidates its cached lamp shadow',
      );
      assert.ok(
        Math.abs(bakedBlock - blocked) < 2,
        'cached and moving silhouettes cast the same shadow',
      );
      assert.ok(
        unblocked > blocked + 6,
        'an actual occluder removes light from the projected ground area',
      );
      assert.ok(
        blocked >= 25,
        'shadows preserve ambient light rather than painting black over the scene',
      );
      assert.ok(
        litPixel([shadowBlock], [lampLight, { ...lampLight, point: { x: 300, y: 90 } }]) >
          blocked + 6,
        'a second light fills the first lamp shadow',
      );
    } finally {
      if (previousDocument === undefined) delete globalThis.document;
      else vi.stubGlobal('document', previousDocument);
      if (previousPath === undefined) delete globalThis.Path2D;
      else vi.stubGlobal('Path2D', previousPath);
    }
    scene.destroy();
    console.log(
      'Tutorial checks passed: progression, seeking, resets, skips, async cancellation, cleanup, duration, artwork burning, and ground lighting.',
    );
  }
});
