import { test } from 'vitest';
import assert from 'node:assert/strict';
test('state regressions', async () => {
  {
    const [
      { Body, Simulation, v },
      { Odometer },
      { TirePaint },
      { SkidTiles },
      { TireMarkTiles },
      { Sparks },
      { VehicleEntity },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/odometer.ts'),
      import('../packages/engine/src/rendering/marks/tire-paint.ts'),
      import('../packages/engine/src/rendering/marks/skid-tiles.ts'),
      import('../packages/engine/src/rendering/marks/tire-mark-tiles.ts'),
      import('../packages/engine/src/rendering/weapons/sparks.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
    ]);
    const sim = new Simulation();
    sim.body.position = v(12, -7);
    sim.body.velocity = v(4, 2);
    sim.body.spin = 0.6;
    sim.car.tires[0].heat = 0.72;
    sim.car.coatWithOil(1);
    sim.car.burnout = true;
    sim.car.health = 31;
    const saved = sim.captureState();
    sim.body.position.x = 99;
    sim.car.tires[0].heat = 0;
    sim.car.washWheel(1);
    sim.car.health = 1;
    sim.restoreState(saved);
    assert.deepEqual(sim.body.position, v(12, -7));
    assert.deepEqual(sim.body.velocity, v(4, 2));
    assert.equal(sim.body.spin, 0.6);
    assert.equal(sim.car.tires[0].heat, 0.72);
    assert.equal(sim.car.burnout, true);
    assert.equal(sim.car.health, 31);
    assert.ok(sim.car.oilGripFactorFor(1) < 1);
    sim.body.position.x = 88;
    sim.restoreState(saved);
    assert.equal(sim.body.position.x, 12, 'a checkpoint can be restored repeatedly');
    const body = new Body();
    body.push(v(600, 0));
    const loadedBody = body.captureState();
    body.reset();
    body.restoreState(loadedBody);
    body.tick(1);
    assert.equal(body.velocity.x, 0.6, 'checkpoint retains a force queued before the next tick');
    const boosted = new Simulation();
    boosted.body.velocity = v(6, 0);
    boosted.tick({ throttle: 1, steer: 0, action: false, boost: true }, 1 / 120);
    const boostRemaining = boosted.car.statusEffects.remaining('boost');
    assert.ok(boostRemaining > 0, 'boost is an active timed status effect');
    const boostState = boosted.captureState();
    const statusEffects = boosted.car.statusEffects;
    for (let step = 0; step < 100; step++)
      boosted.tick({ throttle: 1, steer: 0, action: false }, 1 / 120);
    assert.equal(boosted.car.statusEffects.remaining('boost'), 0);
    boosted.restoreState(boostState);
    assert.equal(boosted.car.statusEffects, statusEffects, 'status effect owner retains identity');
    assert.equal(boosted.car.statusEffects.remaining('boost'), boostRemaining);
    boosted.reset();
    assert.equal(boosted.car.statusEffects.remaining('boost'), 0, 'reset clears the boost');
    const vehicle = new VehicleEntity('player', sim);
    vehicle.setControls({ throttle: 1, steer: -1, action: false, rocket: true }, 'scripted');
    sim.lastInput = { ...vehicle.controls };
    vehicle.weapons.rocket.step(1 / 60, sim, () => {});
    assert.equal(vehicle.weapons.rocket.state, 'opening');
    vehicle.weapons.lightning.discharge([{ x: 1, y: 2 }], [[v(0, 0), v(1, 2)]]);
    const weaponsState = vehicle.weapons.captureState();
    vehicle.weapons.lightning.reset();
    vehicle.weapons.restoreState(weaponsState);
    assert.deepEqual(vehicle.weapons.lightning.visual.paths, [[v(0, 0), v(1, 2)]]);
    vehicle.pickupEffect.trigger({ color: '#349dff', angle: 0.7, velocity: 25 });
    vehicle.pickupEffect.step(0.15);
    const weaponState = vehicle.captureState();
    assert.equal(vehicle.weapons.rocket.state, 'opening', 'saving does not mutate a live weapon');
    vehicle.weapons.reset();
    vehicle.pickupEffect.reset();
    vehicle.restoreState(weaponState);
    assert.deepEqual(
      vehicle.pickupEffect.captureState(),
      weaponState.pickupEffect,
      'entity checkpoints restore the optical direction, color, and fixed-step clock',
    );
    assert.equal(vehicle.weapons.rocket.state, 'opening');
    sim.car.health = 0;
    sim.car.explodedAt = performance.now();
    vehicle.synchronizeLifecycle();
    const vehicleState = vehicle.captureState();
    assert.equal(vehicle.lifecycleState, 'destroyed');
    assert.equal(
      vehicle.weapons.rocket.state,
      'closing',
      'a pending launch is canceled when the car is destroyed',
    );
    assert.equal(
      vehicle.sim.lastInput.rocket,
      undefined,
      'a destroyed vehicle cannot keep firing in the contact step',
    );
    sim.reset();
    vehicle.weapons.reset();
    vehicle.setControls({ throttle: 0, steer: 0, action: false }, 'player');
    vehicle.restoreState(vehicleState);
    assert.equal(vehicle.lifecycleState, 'destroyed');
    assert.equal(vehicle.sim.car.stage, 'exploded');
    assert.equal(vehicle.weapons.rocket.state, 'closing');
    assert.equal(vehicle.controlSource, 'scripted');
    assert.equal(vehicle.controls.rocket, true);
    vehicle.sim.reset();
    vehicle.synchronizeLifecycle();
    assert.equal(vehicle.lifecycleState, 'drivable');
    vehicle.dispose();
    const data = new Map();
    const storage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
    };
    const odometer = new Odometer(storage);
    odometer.add(50, 32);
    odometer.cycleDpi();
    const distance = odometer.captureState();
    odometer.reset();
    odometer.restoreState(distance);
    assert.equal(odometer.total.pixels, 1600);
    assert.equal(odometer.dpiMode, 'screen');
    const paint = new TirePaint();
    paint.touch(0, { color: '#f03', opacity: 0.8, distanceM: 20 });
    paint.track(0, v(10, 10), 0, 0.2, 32);
    const paintState = paint.captureState();
    paint.reset();
    paint.restoreState(paintState);
    assert.equal(paint.marks.length, 1);
    assert.equal(paint.coating(0).color, 'rgb(255 0 51)');
    paint.marks[0].point.x = 500;
    paint.restoreState(paintState);
    assert.equal(paint.marks[0].point.x, 10);
    const path = {
      points: [v(0, 0), v(12, 0)],
      stamps: [],
      contactStamps: 0,
      widthM: 0.2,
      widthPx: 6.4,
      opacity: 0.6,
      nextStamp: 0,
      bounds: { left: 0, right: 12, bottom: 0, top: 0 },
    };
    const skids = new SkidTiles();
    skids.add(path, () => {});
    const skidState = skids.captureState();
    skids.clear();
    skids.restoreState(skidState, () => {});
    assert.equal(skids.captureState().length, 1);
    const marks = new TireMarkTiles();
    marks.seed(paint.marks, 32);
    const markState = marks.captureState();
    marks.clear();
    marks.restoreState(markState);
    assert.equal(marks.captureState().marks.length, 1);
    const sparks = new Sparks(() => 0.5);
    sparks.emit({
      point: v(0, 0),
      velocity: v(-160, 50),
      normal: v(1, 0),
      pixelsPerMeter: 32,
      wall: { x: -1, y: -1, width: 2, height: 2 },
    });
    const sparkCount = sparks.count;
    const sparkState = sparks.captureState();
    sparks.reset();
    sparks.restoreState(sparkState);
    assert.equal(sparks.count, sparkCount);
    console.log(
      'Vehicle lifecycle, weapon and physics checkpoints, odometer, paint, tiles, and sparks restore passed.',
    );
  }
});
