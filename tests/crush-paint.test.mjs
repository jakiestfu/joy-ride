import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('crush paint regressions', async () => {
  class Element {
    dataset = {};
    isConnected = true;
    style = { scale: '', opacity: '', transform: '', transition: '', transformOrigin: '' };
    tokens = new Set(['host-class']);
    classList = {
      contains: (token) => this.tokens.has(token),
      add: (...tokens) => tokens.forEach((t) => this.tokens.add(t)),
      remove: (token) => this.tokens.delete(token),
    };
  }
  for (const key of ['Node', 'Element', 'HTMLElement']) vi.stubGlobal(key, Element);
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  {
    const [
      { DomCollisions },
      { Simulation },
      { parsePlaygroundAttributes, validateObjectSpec },
      { createCrushPaintBurst, advanceCrushPaintBurst },
      { maskBoxCoverage },
    ] = await Promise.all([
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/authoring/config/schema.ts'),
      import('../packages/engine/src/physics/paint/crush-paint.ts'),
      import('../packages/engine/src/physics/vehicle/vehicle-mask.ts'),
    ]);
    const parsed = parsePlaygroundAttributes({
      attributes: [
        { name: 'data-jr-crushable', value: '' },
        { name: 'data-jr-crushable-crushed-class', value: 'is-crushed host-class' },
        { name: 'data-jr-crushable-crushed-paint-color', value: '#8caa27' },
      ],
    });
    validateObjectSpec(parsed);
    assert.deepEqual(parsed, {
      crushable: { crushedClass: 'is-crushed host-class', crushedPaintColor: '#8caa27' },
    });
    assert.throws(
      () => validateObjectSpec({ crushable: { crushedPaintColor: '#ff000' } }),
      'invalid pigment is rejected before contact',
    );
    validateObjectSpec({ crushable: { crushedPaintColor: [140, 170, 39] } });
    const sim = new Simulation();
    sim.setMode('car');
    sim.body.position = { x: 0, y: 0 };
    sim.body.angle = 0;
    const element = new Element();
    const scene = new DomCollisions();
    scene.specFor = () => parsed;
    scene.vehicleMask = () => ({
      lengthM: 4,
      widthM: 2,
      alpha: { columns: 8, rows: 8, solid: new Uint8Array(64).fill(1) },
    });
    scene.solidObjects = [];
    scene.runs = [];
    scene.crushables = [{ element, rect: { x: -20, y: -20, width: 40, height: 40 }, points: 10 }];
    const spills = [];
    let events = 0;
    scene.onCrush = () => events++;
    const renderer = {
      documentScale: () => 28,
      documentPoint: (p) => p,
      carVisualOffset: () => ({ x: 0, y: 0 }),
      worldFromDocument: (p) => ({ x: p.x / 28, y: -p.y / 28 }),
      emitPaint: (...args) => spills.push(args),
    };
    // A 112px-long car ends at x=56. This object is touched but only 30% covered.
    scene.crushables[0].rect.x = 44;
    scene.stepVehicle(sim, renderer);
    assert.equal(events, 0, 'bumper contact below half coverage does not crush');
    assert.equal(spills.length, 0, 'a graze cannot emit crushed paint');
    assert.ok(!element.tokens.has('is-crushed'));
    scene.crushables[0].rect.x = 36;
    scene.stepVehicle(sim, renderer);
    assert.equal(events, 1, 'half coverage crushes on the same physics tick');
    assert.ok(element.tokens.has('is-crushed'), 'ordinary element receives the configured class');
    assert.equal(element.style.opacity, '', 'custom class owns appearance without default fade');
    assert.equal(element.style.transform, '', 'custom class avoids default skew');
    assert.equal(spills.length, 4, 'one wet core and three smaller irregular lobes');
    assert.ok(spills.every((s) => Number.isFinite(s[0].x) && s[2] > 0));
    assert.deepEqual(spills[0][3], [140, 170, 39]);
    scene.stepVehicle(sim, renderer);
    assert.equal(events, 1);
    assert.equal(spills.length, 4, 'staying on an object never duplicates its spill');
    const maskForTest = scene.vehicleMask;
    delete scene.specFor;
    delete scene.vehicleMask;
    scene.setPlayground({
      objects: [{ id: 'first-crush', target: element, spec: parsed }],
      subscribe: () => () => {},
    });
    const checkpoint = scene.captureState();
    scene.restoreCrushables();
    scene.restoreState(checkpoint);
    assert.ok(element.tokens.has('is-crushed'), 'checkpoint restores the owned crushed class');
    scene.vehicleMask = maskForTest;
    scene.restoreCrushables();
    assert.ok(element.tokens.has('host-class'));
    assert.ok(!element.tokens.has('is-crushed'), 'reset removes only engine-added tokens');
    assert.ok(!('jrCrushed' in element.dataset));
    const original = new Element();
    scene.specFor = () => ({ crushable: true });
    scene.crushables = [
      { element: original, rect: { x: -20, y: -20, width: 40, height: 40 }, points: 0 },
    ];
    scene.stepVehicle(sim, renderer);
    assert.equal(original.style.opacity, '0.45', 'plain crushables retain existing behavior');
    assert.equal(spills.length, 4, 'no pigment means no spill');
    const neighbor = new Element();
    scene.crushables = [
      { element: neighbor, rect: { x: -20, y: -20, width: 40, height: 40 }, points: 0 },
    ];
    scene.stepVehicle(sim, renderer);
    scene.setPlayground({
      objects: [
        { id: 'original', target: original },
        { id: 'neighbor', target: neighbor },
      ],
      subscribe: () => () => {},
    });
    assert.equal(scene.resetObject('original'), true);
    assert.equal(original.style.opacity, '', 'one-object reset restores the crushed target');
    assert.equal(neighbor.style.opacity, '0.45', 'neighbor remains crushed');
    assert.equal(scene.crushed.has(neighbor), true);
    assert.equal(scene.resetObject('missing'), false);
    scene.restoreCrushables();
    const a = createCrushPaintBurst({ x: 0, y: 0, width: 40, height: 40 }, 28, '#8caa27');
    const b = createCrushPaintBurst({ x: 0, y: 0, width: 80, height: 80 }, 28, '#8caa27');
    assert.equal(b.amount, a.amount * 4, 'doubling both dimensions emits four times the pigment');
    const scaled = createCrushPaintBurst({ x: 0, y: 0, width: 80, height: 80 }, 56, '#8caa27');
    assert.ok(
      Math.abs(scaled.amount - a.amount) < 1e-9,
      'camera scale cannot change physical spill size',
    );
    assert.ok(
      a.radiusM * 28 * 2 < 40 * 0.65,
      'wet core diameter remains below 65% of the element size',
    );
    for (const hz of [30, 60, 120]) {
      const burst = createCrushPaintBurst({ x: 0, y: 0, width: 40, height: 40 }, 28, '#8caa27');
      let total = 0,
        firstRadius = 0,
        lastRadius = 0;
      for (let tick = 0; tick < hz; tick++) {
        const doses = advanceCrushPaintBurst(burst, 1 / hz);
        if (doses.length) {
          if (!firstRadius) firstRadius = doses[0].radiusM;
          lastRadius = doses[0].radiusM;
          total += doses.reduce((sum, d) => sum + d.amount, 0);
        }
      }
      assert.ok(
        lastRadius > firstRadius * 1.5,
        'emission grows outward instead of stamping its full footprint',
      );
      assert.ok(
        Math.abs(total - burst.amount) < 1e-9,
        'frame rate cannot change emitted pigment amount',
      );
      assert.equal(advanceCrushPaintBurst(burst, 1).length, 0, 'finite burst stops emitting');
    }
    assert.equal(scene.crushSpills.size, 0, 'reset cancels pending emissions');
    const solid = { columns: 8, rows: 8, solid: new Uint8Array(64).fill(1) };
    const shape = {
      center: { x: 0, y: 0 },
      forward: { x: 1, y: 0 },
      side: { x: 0, y: 1 },
      halfLength: 56,
      halfWidth: 28,
    };
    const box = { center: { x: 56, y: 0 }, halfX: { x: 20, y: 0 }, halfY: { x: 0, y: 20 } };
    assert.equal(maskBoxCoverage(solid, shape, box), 0.5, 'half coverage measures object area');
    const transparent = { ...solid, solid: new Uint8Array(64) };
    assert.equal(
      maskBoxCoverage(transparent, shape, box),
      0,
      'transparent sprite pixels never count',
    );
    const angle = Math.PI / 3;
    const rotate = (p) => ({
      x: p.x * Math.cos(angle) - p.y * Math.sin(angle),
      y: p.x * Math.sin(angle) + p.y * Math.cos(angle),
    });
    assert.equal(
      maskBoxCoverage(
        solid,
        { ...shape, forward: rotate(shape.forward), side: rotate(shape.side) },
        { center: rotate(box.center), halfX: rotate(box.halfX), halfY: rotate(box.halfY) },
      ),
      0.5,
      'rotated car and object retain the threshold',
    );
    assert.equal(
      maskBoxCoverage(
        solid,
        { ...shape, halfLength: 112, halfWidth: 56 },
        { center: { x: 112, y: 0 }, halfX: { x: 40, y: 0 }, halfY: { x: 0, y: 40 } },
      ),
      0.5,
      'zoom does not alter coverage',
    );
    console.log(
      'Crush paint passed: canonical HTML/JS options, real mask contact, class ownership/reset, optional pigment, single emission, generic elements, existing squash and area-scaled independent paint bursts.',
    );
  }
});
