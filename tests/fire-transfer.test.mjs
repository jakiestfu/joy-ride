import { test, vi } from 'vitest';
import assert from 'node:assert/strict';

test('fire transfers from burning ink to a fuel div and onward to nearby ink', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const [{ DomCollisions, CombustibleObject }, { flamethrowerDefaults }] = await Promise.all([
    import('../packages/engine/src/physics/dom-collisions.ts'),
    import('../packages/engine/src/vehicle/presets.ts'),
  ]);
  const piece = (x) => ({
    base: { x, y: 0, width: 12, height: 12 },
    ink: { x, y: 0, width: 12, height: 12 },
    source: { x: 0, y: 0, width: 12, height: 12 },
    offset: { x: 0, y: 0 },
    angle: 0,
    detached: false,
  });
  const source = piece(0);
  const neighbor = piece(76);
  const scene = new DomCollisions();
  scene.runs = [source, neighbor].map((fragment) => ({
    kind: 'destructible',
    glyphs: [{ ink: fragment.ink, fragments: [fragment] }],
  }));
  scene.artworkFire.burning.set(source, { age: 0, profile: flamethrowerDefaults });
  const element = { style: { opacity: '' }, dataset: {} };
  const fuel = new CombustibleObject(
    element,
    { x: 30, y: 0, width: 32, height: 32 },
    100,
    0,
    { x: 46, y: 16 },
    { alpha: Uint8Array.of(255), pixelWidth: 1, pixelHeight: 1 },
  );
  scene.combustibles.set(element, fuel);
  for (let i = 0; i < 240; i++) {
    const sources = scene.burningFireSources();
    scene.exposeToFire(sources, 1 / 60);
  }
  assert.equal(fuel.stage, 'burning', 'burning ink lights the neighboring fuel object');
  assert.equal(
    scene.artworkFire.burning.has(neighbor),
    true,
    'the lit fuel object ignites nearby ink',
  );
  assert.equal(fuel.explodedAt, null, 'transfer does not skip the fuel burn stage');
});

test('external fire reaches only nearby artwork', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const [{ DomCollisions }, { flamethrowerDefaults }] = await Promise.all([
    import('../packages/engine/src/physics/dom-collisions.ts'),
    import('../packages/engine/src/vehicle/presets.ts'),
  ]);
  const piece = (x) => ({
    base: { x, y: 0, width: 12, height: 12 },
    ink: { x, y: 0, width: 12, height: 12 },
    source: { x: 0, y: 0, width: 12, height: 12 },
    offset: { x: 0, y: 0 },
    angle: 0,
    detached: false,
  });
  const near = piece(20);
  const far = piece(160);
  const scene = new DomCollisions();
  scene.runs = [near, far].map((fragment) => ({
    kind: 'destructible',
    glyphs: [{ ink: fragment.ink, fragments: [fragment] }],
  }));
  const liquid = [{ kind: 'liquid', point: { x: 10, y: 6 }, radiusPx: 12 }];
  for (let i = 0; i < 150; i++) scene.exposeToFire(liquid, 1 / 60);
  assert.equal(scene.artworkFire.measuredBoundsCount, 2, 'both artwork pieces are indexed');
  assert.ok(scene.artworkFire.flameExposure.get(near) > 0, 'liquid heat reaches the nearby piece');
  assert.equal(scene.artworkFire.burning.has(near), true);
  assert.equal(scene.artworkFire.burning.has(far), false);
  assert.deepEqual(scene.artworkFire.burning.get(near).profile, flamethrowerDefaults);
});

test('material interaction snapshots fire sources and checkpoints pending liquid heat', async () => {
  const { MaterialInteractions } =
    await import('../packages/engine/src/game/material-interactions.ts');
  const liquidIgnitions = [];
  const exposures = [];
  const sources = [
    { kind: 'artwork', point: { x: 10, y: 4 }, radiusPx: 12 },
    { kind: 'fuel', point: { x: 30, y: 4 }, radiusPx: 24 },
  ];
  const scene = {
    burningFireSources: () => sources,
    exposeToFire: (all, dt) => exposures.push({ all: [...all], dt }),
  };
  const renderer = {
    burningLiquidSources: () => [{ kind: 'liquid', point: { x: 60, y: 4 }, radiusPx: 10 }],
    igniteLiquidsFromFire: (page) => liquidIgnitions.push([...page]),
  };
  const interactions = new MaterialInteractions(scene, renderer);
  interactions.stepFire(0.1);
  assert.equal(liquidIgnitions.length, 0);
  const saved = interactions.captureState();
  interactions.stepFire(0.05);
  assert.deepEqual(liquidIgnitions, [sources]);
  assert.equal(exposures[0].all.length, 3, 'both domains are exposed from one snapshot');
  interactions.restoreState(saved);
  interactions.stepFire(0.05);
  assert.equal(liquidIgnitions.length, 2, 'restored pending heat reaches the same threshold');
  interactions.stepFire(0.1);
  interactions.reset();
  interactions.stepFire(0.05);
  assert.equal(liquidIgnitions.length, 2, 'an immediate world reset clears pending heat');
});

test('built-in heat domains do not rebuild fire sources on every physics tick', async () => {
  const { MaterialInteractions } =
    await import('../packages/engine/src/game/material-interactions.ts');
  let sceneReads = 0;
  let liquidReads = 0;
  const interactions = new MaterialInteractions(
    {
      burningFireSources: () => {
        sceneReads++;
        return [];
      },
      exposeToFire() {},
    },
    {
      burningLiquidSources: () => {
        liquidReads++;
        return [];
      },
    },
  );
  for (let tick = 0; tick < 7; tick++) interactions.stepFire(1 / 120);
  assert.equal(sceneReads, 0);
  assert.equal(liquidReads, 0);
  interactions.stepFire(1 / 120);
  assert.equal(sceneReads, 1);
  assert.equal(liquidReads, 1);
  const saved = interactions.captureState();
  for (let tick = 0; tick < 7; tick++) interactions.stepFire(1 / 120);
  assert.equal(sceneReads, 1);
  interactions.restoreState(saved);
  for (let tick = 0; tick < 8; tick++) interactions.stepFire(1 / 120);
  assert.equal(sceneReads, 2, 'restored heat cadence samples at the same boundary');
});

test('canvas objects exchange heat with liquid and combined fuel uses one lifecycle', async () => {
  const [{ CanvasScene }, { MaterialInteractions }] = await Promise.all([
    import('../packages/engine/src/game/canvas/canvas-scene.ts'),
    import('../packages/engine/src/game/material-interactions.ts'),
  ]);
  const rectangle = (id, x) => ({
    id,
    position: { x, y: 0 },
    shape: { type: 'rectangle', width: 1, height: 1 },
    burnable: { spreadSeconds: 0.1, burnSeconds: 2 },
  });
  const scene = new CanvasScene({
    version: 1,
    spawn: { position: { x: 0, y: 0 }, angle: 0 },
    objects: [rectangle('source', 0), rectangle('neighbor', 1.5), rectangle('wet-target', 4)],
  });
  scene.objects.get('source').inkBurn.age = 0.2;
  const liquidIgnitions = [];
  const renderer = {
    burningLiquidSources: () => [{ point: { x: 112, y: 0 }, radiusPx: 12, spreadSeconds: 0.1 }],
    igniteLiquidsFromFire: (sources) => liquidIgnitions.push(sources),
  };
  const interactions = new MaterialInteractions(scene, renderer);
  for (let i = 0; i < 4; i++) interactions.stepFire(0.05);
  assert.notEqual(
    scene.objects.get('neighbor').inkBurn.age,
    null,
    'canvas fire crosses to a neighbor',
  );
  assert.notEqual(
    scene.objects.get('wet-target').inkBurn.age,
    null,
    'liquid fire heats canvas material',
  );
  assert.ok(liquidIgnitions.length > 0 && liquidIgnitions[0].length > 0);

  const fuel = new CanvasScene({
    version: 1,
    spawn: { position: { x: 0, y: 0 }, angle: 0 },
    objects: [
      {
        ...rectangle('fuel', 3.5),
        combustible: { health: 100 },
        burnable: { ignitionSeconds: 0.2, spreadSeconds: 0.4, burnSeconds: 1 },
      },
    ],
  });
  for (let i = 0; i < 2; i++) fuel.flameContact({ x: 70, y: 0 }, { x: 130, y: 0 }, 4, 0.1);
  assert.equal(fuel.getObject('fuel').burnStage, 'burning');
  assert.equal(fuel.objects.get('fuel').inkBurn.age, null, 'combined fuel has no second ink fire');
  fuel.flameContact({ x: 70, y: 0 }, { x: 130, y: 0 }, 4, 0.1);
  assert.equal(fuel.getObject('fuel').destroyed, true);
});
