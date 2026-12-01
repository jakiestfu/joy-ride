import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('smoke regressions', async () => {
  try {
    const { burnSmokeTail, burnSmokeTailSeconds } =
      await import('../packages/engine/src/rendering/webgl-fluid/burn-smoke-tail.ts');
    assert.equal(burnSmokeTail(0).opacity, 1);
    assert.equal(burnSmokeTail(burnSmokeTailSeconds).opacity, 0);
    assert.ok(burnSmokeTail(2.5).opacity > burnSmokeTail(2.8).opacity);
    assert.ok(burnSmokeTail(2.8).opacity > burnSmokeTail(3.1).opacity);
    assert.ok(burnSmokeTail(2.8).dissipation > burnSmokeTail(0).dissipation);
    const [{ Renderer }, { VolumetricEffects }, { ghostFluidConfig, ghostShapePoints }] =
      await Promise.all([
        import('../packages/engine/src/rendering/renderer.ts'),
        import('../packages/engine/src/rendering/fluid/volumetric-effects.ts'),
        import('../packages/engine/src/rendering/fluid/ghost-fluid.ts'),
      ]);
    const ghostMask = {
      lengthM: 4.8,
      widthM: 2,
      alpha: { columns: 9, rows: 4, solid: new Uint8Array(36).fill(1) },
    };
    const ghostEmission = (velocity, quality = 'high') => {
      let sources, body, silhouette;
      const fluid = {
        available: true,
        align() {},
        injectSilhouette: (alpha, shape, amount) => {
          silhouette = { alpha, shape, amount };
        },
        injectBatch: (batch) => {
          sources = batch;
        },
        step: (_elapsed, value) => {
          body = value;
        },
      };
      const vehicle = {
        id: 'ghost',
        isGhost: true,
        sim: {
          body: { position: { x: 0, y: 0 }, velocity, angle: 0, spin: 0 },
        },
      };
      const volumetrics = Object.assign(Object.create(VolumetricEffects.prototype), {
        ghostWallCoverage: new Map(),
        ghostEmergence: new Map(),
        ghostClock: 0,
        quality,
        camera: {
          zoom: 28,
          pixelSpace: true,
          sceneScroll: () => ({ x: 0, y: 0 }),
          screen: () => ({ x: 0, y: 0 }),
        },
        prepareGhost: () => fluid,
      });
      volumetrics.stepGhost(
        1 / 20,
        [vehicle],
        [],
        () => ghostMask,
        {},
        () => ({ x: 0, y: 0 }),
      );
      assert.equal(
        silhouette.alpha,
        ghostMask.alpha,
        'the actual vehicle mask feeds the smoke field',
      );
      assert.ok(silhouette.amount > 0, 'the body emits volumetric density, not a blurred sprite');
      return { sources, body, silhouette };
    };
    const qualityLevels = ['low', 'medium', 'high'];
    const outlineCounts = qualityLevels.map(
      (quality) => ghostShapePoints(ghostMask.alpha, quality).length,
    );
    assert.ok(
      outlineCounts[2] > outlineCounts[1] && outlineCounts[1] > outlineCounts[0],
      'ghost silhouette emission detail follows the quality setting',
    );
    assert.equal(
      ghostShapePoints(ghostMask.alpha),
      ghostShapePoints(ghostMask.alpha, 'high'),
      'ghost defaults to high detail',
    );
    let referenceAmount;
    for (const quality of [...qualityLevels, 'low', 'high']) {
      const emitted = ghostEmission({ x: 0, y: 0 }, quality).sources;
      assert.equal(
        emitted.length,
        ghostShapePoints(ghostMask.alpha, quality).length,
        'live ghost emission uses the selected detail after quality changes',
      );
      const amount = emitted.reduce((total, source) => total + source.amount, 0);
      referenceAmount ??= amount;
      assert.ok(
        Math.abs(amount - referenceAmount) < 1e-8,
        'higher quality refines the outline without multiplying smoke density',
      );
    }
    const layerUpdates = [];
    const { FluidQualityGovernor } =
      await import('../packages/engine/src/rendering/fluid/fluid-quality-governor.ts');
    const rendererQuality = Object.assign(Object.create(Renderer.prototype), {
      quality: 'medium',
      fluidGovernor: new FluidQualityGovernor(),
      ...Object.fromEntries(
        ['volumetrics', 'liquidLayer', 'combustion'].map((name) => [
          name,
          { setQuality: (value) => layerUpdates.push([name, value]) },
        ]),
      ),
    });
    rendererQuality.setQuality('high');
    assert.deepEqual(
      layerUpdates,
      ['volumetrics', 'liquidLayer', 'combustion'].map((name) => [name, 'high']),
      'all active fluid layers receive the same requested quality',
    );
    for (const quality of ['high', 'medium', 'low']) {
      const slow = ghostEmission({ x: 2, y: -1 }, quality);
      assert.deepEqual(
        slow.body.velocity,
        { x: 56, y: 28 },
        'ordinary motion keeps its natural smoke influence',
      );
      const fast = ghostEmission({ x: 60, y: -80 }, quality);
      const faster = ghostEmission({ x: 120, y: -160 }, quality);
      assert.ok(
        Math.abs(
          Math.hypot(fast.body.velocity.x, fast.body.velocity.y) -
            ghostFluidConfig.maxMotionSpeedPxPerSecond,
        ) < 1e-8,
        'high speed cannot stretch ghost smoke through body entrainment',
      );
      assert.equal(
        fast.body.velocity.x / fast.body.velocity.y,
        0.75,
        'clamping preserves travel direction',
      );
      assert.deepEqual(
        faster.sources,
        fast.sources,
        'source flow and wake density stay bounded as vehicle speed doubles',
      );
      const idle = ghostEmission({ x: 0, y: 0 }, quality);
      assert.deepEqual(
        idle.body.velocity,
        { x: 0, y: -0 },
        'stationary smoke gains no artificial forward motion',
      );
      assert.ok(
        idle.sources.every(
          (source) =>
            source.amount > 0 && Number.isFinite(source.flow.x) && Number.isFinite(source.flow.y),
        ),
      );
      const reverse = ghostEmission({ x: -100, y: 0 }, quality);
      assert.equal(
        reverse.body.velocity.x,
        -ghostFluidConfig.maxMotionSpeedPxPerSecond,
        'reverse travel shares the same smoke speed limit',
      );
    }
    let canvas2dRequests = 0;
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: (type) => {
          if (type === 'webgl2') return null;
          canvas2dRequests++;
          return {
            createImageData: (width, height) => ({
              data: new Uint8ClampedArray(width * height * 4),
            }),
            putImageData() {},
          };
        },
      }),
    });
    const { FluidEffects } =
      await import('../packages/engine/src/rendering/fluid/fluid-effects.ts');
    const smokeErrors = [];
    const smokeError = console.error;
    console.error = (...args) => smokeErrors.push(args);
    let smoke;
    try {
      smoke = new FluidEffects(960, 540, 'high');
    } finally {
      console.error = smokeError;
    }
    assert.match(smokeErrors[0]?.[0] ?? '', /requires WebGL2/);
    assert.equal(smoke.usesWebGL, false);
    assert.equal(smoke.managedBytes, 0);
    assert.equal(canvas2dRequests, 0, 'unsupported smoke must not create a Canvas2D solver');
    const view = { origin: { x: 0, y: 0 }, scaleX: 1, scaleY: 1 };
    smoke.align(view);
    smoke.inject({ x: 480, y: 270 }, 2, { x: 0, y: 0 }, 36, 0);
    smoke.disturb({ x: 480, y: 270 }, { x: 2, y: 0 }, 36, 1 / 30);
    smoke.step(1 / 30, null);
    smoke.draw(
      {
        drawImage() {
          throw new Error('unsupported smoke should not render');
        },
      },
      view,
    );
    smoke.setQuality('medium');
    smoke.resize(1920, 1080);
    smoke.reset();
    assert.deepEqual(smoke.resolution, {
      quality: 'medium',
      cols: 0,
      rows: 0,
      engine: 'WebGL2 required',
    });
    assert.equal(canvas2dRequests, 0, 'smoke operations must not create a CPU fallback');
    const { createFireFluid, WebGLFluid } =
      await import('../packages/engine/src/rendering/webgl-fluid/solver.ts');
    // Uniform camera pullback should preserve fluid state and the physical output bitmap.
    // This exercises resize itself; touching GL here would indicate an unnecessary allocation.
    for (const [quality, simulationSide, dyeSide] of [
      ['low', 96, 512],
      ['medium', 160, 960],
      ['high', 320, 1536],
    ]) {
      let bitmapWrites = 0;
      const canvas = {
        get width() {
          return 1000;
        },
        set width(_v) {
          bitmapWrites++;
        },
        get height() {
          return 500;
        },
        set height(_v) {
          bitmapWrites++;
        },
      };
      const buffers = [{}],
        velocity = {},
        dye = {};
      const originalView = { origin: { x: 500, y: 250 }, scaleX: 28, scaleY: -28 };
      const field = Object.assign(Object.create(WebGLFluid.prototype), {
        lost: false,
        width: 1000,
        height: 500,
        pixelRatio: 1,
        quality,
        canvas,
        allSurfaces: buffers,
        simulation: { width: simulationSide, height: simulationSide / 2 },
        dyeSize: { width: dyeSide, height: dyeSide / 2 },
        velocity,
        dye,
        view: originalView,
        flameOrigin: { x: 100, y: 150 },
        active: true,
        idle: 0,
      });
      Object.defineProperty(field, 'gl', {
        get() {
          throw new Error('Camera zoom reallocated GPU fields');
        },
      });
      field.resize(2000, 1000, false, 0.5);
      assert.equal(field.allSurfaces, buffers);
      assert.equal(field.velocity, velocity);
      assert.equal(field.dye, dye);
      assert.deepEqual(
        field.view,
        { origin: { x: 1000, y: 500 }, scaleX: 56, scaleY: -56 },
        'Retained smoke has the correct transform for its new aperture',
      );
      field.resize(1000, 500, false, 1);
      assert.deepEqual(
        field.view,
        originalView,
        'Zooming back preserves world-space smoke alignment',
      );
      assert.deepEqual(field.flameOrigin, { x: 100, y: 150 });
      field.resize(1429, 714, false, 0.7);
      assert.equal(
        field.allSurfaces,
        buffers,
        'Independent scene rounding does not reallocate GPU fields',
      );
      assert.equal(
        bitmapWrites,
        0,
        'Physical-size buffers do not grow with logical camera distance',
      );
    }
    assert.throws(
      () => createFireFluid(240, 160, 'medium'),
      /WebGL2|floating point/,
      'the shared fire solver must require WebGL2 rather than a CPU fallback',
    );
    const { TireFire } = await import('../packages/engine/src/rendering/fire/tire-fire.ts');
    const tireFire = new TireFire();
    tireFire.ignite({ x: 40, y: 80 }, { x: 170, y: 80 }, 18, 2, 8);
    assert.ok(tireFire.count > 0, 'the tire path stores ignition points for the shared field');
    assert.ok(tireFire.stamps().every((stamp) => stamp.stir === false));
    tireFire.reset();
    assert.equal(tireFire.count, 0);
    assert.equal(canvas2dRequests, 0, 'no fire path may allocate a Canvas2D solver');
    console.log('Shared fluid smoke and fire GPU requirements checks passed.');
  } finally {
    delete globalThis.document;
  }
});
