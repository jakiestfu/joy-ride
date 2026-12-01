import { test } from 'vitest';
import assert from 'node:assert/strict';
test('liquid definition regressions', async () => {
  {
    const [
      { defineLiquid, liquidKind, liquidColor, liquidConfig },
      { GroundLiquids },
      { applyVehicleLiquidContacts },
      { VehicleEntity },
      { Simulation },
      { Renderer },
      { RenderCamera },
      { LiquidAuthoring },
      { LiquidLayer },
      { CanvasWorld },
    ] = await Promise.all([
      import('../packages/engine/src/physics/liquid/liquid-config.ts'),
      import('../packages/engine/src/rendering/fluid/ground-liquids.ts'),
      import('../packages/engine/src/rendering/vehicle/vehicle-liquid-contact.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/rendering/renderer.ts'),
      import('../packages/engine/src/rendering/scene/render-camera.ts'),
      import('../packages/engine/src/rendering/fluid/liquid-authoring.ts'),
      import('../packages/engine/src/rendering/fluid/liquid-layer.ts'),
      import('../packages/engine/src/game/canvas/canvas-world.ts'),
    ]);
    const effect = {
      lifetime: { unit: 'seconds', amount: 3 },
      modifiers: { grip: 0.015, speed: 1.3, driveForce: 1.2 },
      additiveModifiers: { forwardAccelerationMps2: 2.5 },
    };
    const ice = defineLiquid('test-ice', { base: 'water', color: '#b4e6f2', effect });
    assert.equal(liquidKind(ice), 'custom:test-ice');
    assert.deepEqual(liquidConfig[ice.kind].color, [180, 230, 242]);
    assert.deepEqual(liquidColor([245, 23, 190]), [245, 23, 190]);
    for (const color of ['red', '#abc', '#GGGGGG', [0, 256, 0], [NaN, 0, 0]])
      assert.throws(() => liquidColor(color));
    assert.throws(() =>
      defineLiquid('bad', {
        base: 'water',
        effect: { ...effect, lifetime: { unit: 'seconds', amount: -1 } },
      }),
    );
    assert.throws(() => liquidKind('custom:missing'));
    assert.throws(() => defineLiquid('test-ice', { base: 'water' }));
    const stickyPaint = defineLiquid('sticky-test-paint', { base: 'paint', deformation: 2 });
    assert.equal(liquidConfig[stickyPaint.kind].deformation, 2);
    assert.equal(liquidConfig[ice.kind].deformation, liquidConfig.water.deformation);
    for (const deformation of [-1, 5, NaN, Infinity])
      assert.throws(
        () => defineLiquid('invalid-deformation', { base: 'paint', deformation }),
        RangeError,
      );
    // A real material sample must keep its custom identity even though it washes like water.
    const pools = new GroundLiquids();
    pools.fields = [
      {
        id: 1,
        kind: ice.kind,
        color: [180, 230, 242],
        center: { x: 0, y: 0 },
        pixelsPerMeter: 28,
        extentM: 4,
        fluid: { densityAt: () => 0.8 },
      },
    ];
    const contact = pools.sampleContact({ x: 0, y: 0 });
    assert.deepEqual(contact.materials, [ice.kind]);
    assert.deepEqual(contact.paints, []);
    const vehicle = new VehicleEntity('custom-liquid-test', new Simulation());
    effect.modifiers.grip = 0.8; // Registration owns a copy, not the caller's mutable object.
    applyVehicleLiquidContacts(
      vehicle,
      [contact, contact, contact, contact],
      [],
      1 / 60,
      28,
      false,
      true,
    );
    assert.ok(Math.abs(vehicle.sim.car.statusEffects.factor('grip') - 0.015) < 0.0001);
    assert.equal(vehicle.sim.car.statusEffects.factor('speed'), 1.3);
    assert.equal(vehicle.sim.car.statusEffects.bonus('forwardAccelerationMps2'), 2.5);
    vehicle.sim.car.statusEffects.advance(0, 1.5);
    assert.ok(Math.abs(vehicle.sim.car.statusEffects.factor('grip') - 0.5075) < 0.0001);
    vehicle.sim.car.statusEffects.advance(0, 1.5);
    assert.equal(vehicle.sim.car.statusEffects.factor('grip'), 1);
    assert.equal(vehicle.sim.car.statusEffects.bonus('forwardAccelerationMps2'), 0);
    const dry = new Simulation();
    const icy = new Simulation();
    dry.body.velocity = { x: 8, y: 4 };
    icy.body.velocity = { x: 8, y: 4 };
    for (let wheel = 0; wheel < 4; wheel++)
      icy.car.statusEffects.apply(
        'ice',
        { lifetime: { unit: 'seconds', amount: 3 }, modifiers: { grip: 0.015 } },
        wheel,
      );
    for (let step = 0; step < 120; step++) {
      dry.tick({ throttle: 0, steer: 0, action: false }, 1 / 120, null);
      icy.tick({ throttle: 0, steer: 0, action: false }, 1 / 120, null);
    }
    assert.ok(
      Math.abs(icy.body.velocity.y) > Math.abs(dry.body.velocity.y) + 1,
      'ice retains substantial sideways motion instead of gripping',
    );
    // Exercise public deposit/reset behavior with a host-independent recording sink.
    const renderer = Object.assign(Object.create(Renderer.prototype), {
      view: new RenderCamera(false, false, () => {}),
    });
    let resets = 0;
    const deposits = [];
    const fields = {
      reset: () => {
        resets++;
        deposits.length = 0;
      },
      pour: (...args) => deposits.push(args),
      step() {},
    };
    renderer.view.documentPoint = (point) => ({ x: point.x * 28, y: -point.y * 28 });
    renderer.view.worldFromDocument = (point) => ({ x: point.x / 28, y: -point.y / 28 });
    renderer.view.documentScale = () => 28;
    const layer = Object.assign(Object.create(LiquidLayer.prototype), {
      camera: renderer.view,
      fields,
      authoring: new LiquidAuthoring(fields, renderer.view, false),
    });
    renderer.liquidLayer = layer;
    renderer.addLiquid('paint', { at: { x: 2, y: 3 }, color: '#ff42a1', amount: 8, initial: true });
    renderer.addLiquid('oil', { at: { x: 8, y: 9 }, amount: 4 });
    const initial = layer.authoring.captureState().initialPuddles;
    assert.equal(initial.length, 1);
    assert.deepEqual(initial[0].point, { x: 56, y: -84 });
    assert.deepEqual(initial[0].color, [255, 66, 161]);
    deposits.length = 0;
    layer.restoreInitialPuddles();
    assert.ok(deposits.length > 0 && deposits.every(([kind]) => kind === 'paint'));
    renderer.setInitialPuddles([{ kind: 'water', point: { x: 0, y: 0 }, amount: 2 }]);
    assert.equal(resets, 1, 'replacing a level removes its previous fields');
    assert.ok(deposits.every(([kind]) => kind === 'water'));
    const world = Object.create(CanvasWorld.prototype);
    world.options = {};
    world.renderer = renderer;
    world.addedInitialLiquids = [];
    world.scene = {
      getDefinition: () => ({ version: 1, spawn: { position: { x: 0, y: 0 } }, objects: [] }),
    };
    world.addLiquid(ice, { at: { x: 4, y: 5 }, color: '#abcdef', initial: true });
    world.addLiquid('paint', { at: { x: 1, y: 2 } });
    assert.equal(world.getLevel().liquids.length, 1);
    assert.equal(world.getLevel().liquids[0].kind, ice.kind);
    let restored = false;
    world.release = () => {};
    world.world = {
      restoreState: () => {
        restored = true;
        layer.authoring.restoreState({
          ...layer.authoring.captureState(),
          initialPuddles: [],
        });
      },
      sim: {},
    };
    world.loop = { reset() {} };
    world.focus = () => {};
    world.reset();
    assert.ok(restored);
    assert.equal(
      layer.authoring.captureState().initialPuddles.length,
      1,
      'runtime initial deposits return after checkpoint reset',
    );
    assert.equal(layer.authoring.captureState().initialPuddles[0].kind, ice.kind);
    console.log(
      'Custom liquids: validated definitions, per-wheel status decay, arbitrary colors and scene-owned reset pass.',
    );
  }
});
