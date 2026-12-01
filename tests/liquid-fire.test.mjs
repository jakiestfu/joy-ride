import { test } from 'vitest';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
test('liquid fire regressions', async () => {
  {
    const [
      { LiquidFire, igniteLiquidFire },
      { defineLiquid, liquidConfig },
      { objectBurnLifetime },
    ] = await Promise.all([
      import('../packages/engine/src/rendering/fluid/liquid-fire.ts'),
      import('../packages/engine/src/physics/liquid/liquid-config.ts'),
      import('../packages/engine/src/physics/combustion/combustible.ts'),
    ]);
    const make = (x, cells, life = 12) => {
      const density = new Float32Array(32 * 32);
      for (const [cx, cy] of cells)
        for (let y = cy * 4; y < (cy + 1) * 4; y++)
          for (let xx = cx * 4; xx < (cx + 1) * 4; xx++) density[y * 32 + xx] = 1;
      return new LiquidFire(density, 32, { x, y: 0, width: 80, height: 80 }, life, 1, 10);
    };
    const path = [
      ...Array.from({ length: 8 }, (_, i) => [i, 0]),
      ...Array.from({ length: 6 }, (_, i) => [7, i + 1]),
      ...Array.from({ length: 8 }, (_, i) => [i, 7]),
    ];
    const first = make(
      0,
      path.concat([
        [2, 3],
        [2, 4],
      ]),
    );
    const next = make(80, [
      [0, 7],
      [1, 7],
      [2, 7],
    ]);
    igniteLiquidFire([first, next], { x: 5, y: 5 }, 0, 0);
    assert.equal(first.starts[0], 0);
    assert.ok(
      first.starts[7 * 8] > 17,
      'The front follows wet cells around the U instead of crossing dry space',
    );
    assert.equal(
      first.starts[3 * 8 + 2],
      Infinity,
      'A disconnected island in the same texture remains unlit',
    );
    assert.ok(Number.isFinite(next.starts[7 * 8 + 2]), 'Fire crosses a connected field seam');
    first.update(1, 0.1);
    assert.ok(first.alpha[0] > 0);
    assert.equal(first.alpha[31 * 32], 0, 'The far end remains unlit before the front arrives');
    assert.equal(first.alpha[14 * 32 + 10], 0, 'Isolated areas never emit fire');
    assert.equal(first.ends[7 * 8] - first.starts[7 * 8], 12);
    const one = make(0, [[0, 0]], 20);
    igniteLiquidFire([one], { x: 5, y: 5 }, 0, 0);
    let remaining = 1;
    for (let i = 1; i <= 200; i++) {
      one.update(i * 0.1, 0.1);
      remaining *= Math.exp(-one.rates[0] * 0.1);
      if (i === 100) assert.ok(remaining > 0.24 && remaining < 0.26);
    }
    assert.ok(remaining < 0.00001, 'Fuel reaches zero when the fire ends');
    assert.ok(one.complete);
    assert.equal(one.alpha.some(Boolean), false);
    const custom = defineLiquid('fire-test-oil', {
      base: 'oil',
      burnLifetime: 25,
      fireSpreadMps: 0.8,
    });
    assert.equal(liquidConfig[custom.kind].burnLifetime, 25);
    assert.equal(liquidConfig[custom.kind].fireSpreadMps, 0.8);
    const { cloneState } = await import('../packages/engine/src/state/clone-state.ts');
    const saved = cloneState(first);
    assert.ok(saved instanceof LiquidFire, 'A checkpoint retains the surface fire implementation');
    saved.update(2, 0.1);
    assert.notDeepEqual(saved.alpha, first.alpha, 'Restored fire owns independent mask data');
    const refueled = make(0, [[0, 0]], 20);
    const lit = make(0, [[0, 0]], 20);
    igniteLiquidFire([lit], { x: 5, y: 5 }, 0, 0);
    lit.update(10, 0.1);
    refueled.inherit(lit, 10);
    assert.equal(refueled.ends[0], 30, 'Fresh oil extends the local fuel lifetime');
    const { GroundLiquids } =
      await import('../packages/engine/src/rendering/fluid/ground-liquids.ts');
    const { definePlayground } =
      await import('../packages/engine/src/authoring/config/definitions.ts');
    assert.equal(liquidConfig.oil.burnable, true);
    assert.equal(liquidConfig['iridescent-oil'].burnable, true);
    for (const kind of ['water', 'paint', 'mud']) assert.equal(liquidConfig[kind].burnable, false);
    const fuelPaint = defineLiquid('fuel-paint', {
      base: 'paint',
      burnable: true,
      burnLifetime: 12,
    });
    const fuelWater = defineLiquid('fuel-water', { base: 'water', burnable: true });
    const safeOil = defineLiquid('safe-oil', { base: 'oil', burnable: false });
    assert.equal(
      liquidConfig[fuelPaint.kind].conductive,
      false,
      'Burnability does not imply conductivity',
    );
    assert.equal(
      liquidConfig[fuelWater.kind].conductive,
      true,
      'A liquid can burn and conduct independently',
    );
    assert.equal(liquidConfig[fuelWater.kind].burnLifetime, 12);
    assert.equal(liquidConfig[fuelWater.kind].fireSpreadMps, liquidConfig.oil.fireSpreadMps);
    assert.equal(
      liquidConfig[safeOil.kind].minimumGrip,
      liquidConfig.oil.minimumGrip,
      'Disabling fire preserves the base material physics',
    );
    const inherited = defineLiquid('inherited-fuel', { base: fuelPaint.kind });
    assert.equal(liquidConfig[inherited.kind].burnable, true);
    for (const burnable of ['true', 1, null])
      assert.throws(() => defineLiquid('bad-burn-flag', { base: 'oil', burnable }), /boolean/);
    assert.equal(
      definePlayground({ liquids: { fuel: { base: 'paint', burnable: true, conductive: false } } })
        .liquids.fuel.burnable,
      true,
    );
    assert.throws(
      () => definePlayground({ liquids: { fuel: { base: 'paint', burnable: 'true' } } }),
      /true or false/,
    );
    const fuelDensity = new Float32Array(32 * 32).fill(1);
    const field = (kind, x) => ({
      id: x + 1,
      kind,
      color: liquidConfig[kind].color,
      center: { x: x + 40, y: 40 },
      extentM: 8,
      pixelsPerMeter: 10,
      resolution: 32,
      poured: 1,
      fluid: {
        captureFuel: () => fuelDensity,
        densityAt: () => 1,
        captureContacts() {},
        step() {},
        dispose() {},
      },
    });
    const fuelPools = new GroundLiquids();
    const paintField = field(fuelPaint.kind, 0),
      waterField = field(fuelWater.kind, 80),
      safeField = field(safeOil.kind, 160),
      remoteField = field(fuelPaint.kind, 240);
    fuelPools.fields = [paintField, waterField, safeField, remoteField];
    fuelPools.igniteAt({ x: 5, y: 5 });
    assert(
      paintField.fire.starts.some(Number.isFinite),
      'A burnable paint-based liquid accepts ordinary ignition',
    );
    assert(
      waterField.fire.starts.some(Number.isFinite),
      'Fire crosses a seam into another burnable liquid family',
    );
    assert.equal(safeField.fire, undefined, 'Nonburnable oil never enters the fire planner');
    assert(
      !remoteField.fire.starts.some(Number.isFinite),
      'Nonburnable liquid cannot bridge a fire front',
    );
    for (let i = 0; i < 90; i++) fuelPools.step(1 / 30);
    assert(
      fuelPools.burningMasks().some((mask) => mask.key === waterField),
      'Burnable water reuses the ordinary full-surface fire mask',
    );
    assert(
      fuelPools.burningSources().some((point) => Number.isFinite(point.x + point.y)),
      'Live liquid fire exposes active fuel cells to neighboring page materials',
    );
    fuelPools.igniteConducted(
      [
        { x: 245, y: 5 },
        { x: 165, y: 5 },
      ],
      1,
    );
    assert(
      remoteField.fire.starts.some(Number.isFinite),
      'Conducted lightning heat can ignite burnable non-oil liquids',
    );
    assert.equal(safeField.fire, undefined, 'Lightning heat also respects burnable:false');
    const totals = [];
    for (const fps of [30, 60, 120]) {
      const liquid = new GroundLiquids();
      let amount = 0;
      const strokes = [];
      liquid.fields = [
        {
          id: 1,
          kind: 'oil',
          color: [5, 8, 9],
          center: { x: 0, y: 0 },
          extentM: 4,
          pixelsPerMeter: 100,
          resolution: 192,
          poured: 0,
          fluid: {
            pour: (a, _t, point, _r, _f, _c, from) => {
              amount += a;
              strokes.push({ from, point });
            },
            zoomOut() {},
            captureContacts() {},
            step() {},
            densityAt: () => 1,
          },
        },
      ];
      for (let i = 0; i <= fps; i++) {
        liquid.pour(
          'oil',
          { x: (i / fps) * 100, y: 0 },
          100,
          0.01 / fps,
          { x: 0, y: 0 },
          undefined,
          'player',
        );
        liquid.step(1 / fps);
      }
      totals.push(amount);
      assert.ok(
        strokes.slice(1).every((stroke) => stroke.from),
        'Each moving dose is a connected stroke',
      );
      liquid.pour('oil', { x: 10, y: 20 }, 100, 0.01, { x: 0, y: 0 }, undefined, 'companion');
      assert.deepEqual(
        strokes.at(-1).from,
        strokes.at(-1).point,
        'Independent vehicles start a new zero-length stroke',
      );
    }
    assert.ok(
      Math.max(...totals) - Math.min(...totals) < 0.001,
      'Moving fuel deposits are stable at 30/60/120 Hz',
    );
    for (const burnLifetime of [0, -1, NaN, Infinity])
      assert.throws(() => defineLiquid('bad-burn', { base: 'oil', burnLifetime }), RangeError);
    const attrs = new Map([['data-jr-burnable-burn-seconds', '24']]);
    const element = { getAttribute: (name) => attrs.get(name) ?? null };
    assert.equal(objectBurnLifetime(element), 24);
    attrs.set('data-jr-breakable-burn-lifetime', '32');
    assert.equal(objectBurnLifetime(element), 32);
    attrs.set('data-jr-breakable-burn-lifetime', '-1');
    assert.equal(objectBurnLifetime(element), undefined);
    console.log(
      'Liquid fire passed: independent burnable/conductive flags, cross-family ignition/spread, nonburnable barriers, lightning heat, wet paths, full masks, continuous consumption and configurable lifetimes.',
    );
  }
});

test('burning-mask lookup stays constant-time for a deposited liquid', async () => {
  const [{ LiquidFire }, { GroundLiquids }] = await Promise.all([
    import('../packages/engine/src/rendering/fluid/liquid-fire.ts'),
    import('../packages/engine/src/rendering/fluid/ground-liquids.ts'),
  ]);
  const resolution = 256;
  const density = new Float32Array(resolution * resolution).fill(1);
  const fire = new LiquidFire(
    density,
    resolution,
    { x: 0, y: 0, width: resolution, height: resolution },
    18,
    3,
    32,
  );
  fire.starts.fill(0);
  fire.ends.fill(18);
  fire.update(1, 1 / 30);
  assert.equal(fire.lit, true);
  const liquids = new GroundLiquids();
  liquids.fields = [{ kind: 'oil', fire, center: { x: 128, y: 128 } }];
  const started = performance.now();
  for (let iteration = 0; iteration < 1000; iteration++)
    assert.equal(liquids.burningMasks().length, 1);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 80, `burning-mask lookup scanned the full 256² mask: ${elapsed}ms`);
});
