import assert from 'node:assert/strict';
import { test } from 'vitest';

test('brake and gas spin rear tires and throw every liquid behind the car', async () => {
  const [
    { drivePedals, readControls },
    { Simulation, magnitude },
    { VehicleEntity },
    { GroundLiquids },
    { emitVehicleTireEffects },
    { liquidSpray },
    { tireSmokeEmission },
    { liquidConfig },
  ] = await Promise.all([
    import('../packages/engine/src/input/keyboard.ts'),
    import('../packages/engine/src/vehicle/simulation.ts'),
    import('../packages/engine/src/vehicle/vehicle-entity.ts'),
    import('../packages/engine/src/rendering/fluid/ground-liquids.ts'),
    import('../packages/engine/src/rendering/vehicle/vehicle-tire-emission.ts'),
    import('../packages/engine/src/rendering/fluid/liquid-spray.ts'),
    import('../packages/engine/src/rendering/marks/tire-smoke.ts'),
    import('../packages/engine/src/physics/liquid/liquid-config.ts'),
  ]);

  assert.deepEqual(drivePedals(false, true), { throttle: -1, brake: 0 });
  assert.deepEqual(drivePedals(true, true), { throttle: 1, brake: 1 });
  assert.deepEqual(
    (({ throttle, brake }) => ({ throttle, brake }))(readControls(new Set(['KeyW', 'KeyS']))),
    drivePedals(true, true),
  );

  const vehicle = new VehicleEntity('burnout-test', new Simulation());
  const sim = vehicle.sim;
  const input = { ...drivePedals(true, true), steer: 0, action: false };
  for (let frame = 0; frame < 120; frame++) sim.tick(input, 1 / 120);
  assert.ok(magnitude(sim.body.velocity) < 0.01, 'service brake holds the car stationary');
  assert.ok(sim.car.burnout, 'brake and gas start the burnout');
  const rear = sim.car.tires.filter((tire) => !tire.front);
  assert.equal(rear.length, 2);
  assert.ok(rear.every((tire) => tire.spinning && tire.skidding));
  const regularSpeed = Math.min(...rear.map((tire) => tire.wheelSurfaceSpeedMps));
  sim.tick({ ...input, boost: true }, 1 / 120);
  assert.ok(
    rear.every((tire) => tire.wheelSurfaceSpeedMps > regularSpeed * 1.5),
    'Boost increases actual rear tread speed',
  );

  for (const [index, kind] of Object.keys(liquidConfig).entries()) {
    const liquids = new GroundLiquids();
    const sprays = [];
    liquids.fields = [
      {
        id: index + 1,
        kind,
        color: liquidConfig[kind].color,
        center: { x: 0, y: 0 },
        extentM: 8,
        pixelsPerMeter: 100,
        resolution: 192,
        poured: 1,
        fluid: {
          densityAt: () => 0.8,
          mayIntersect: () => true,
          drag() {},
          step() {},
          spray(point, direction, radius, amount, energy) {
            sprays.push({ point, direction, radius, amount, energy });
          },
        },
      },
    ];
    const wheels = sim.car.tires.map((tire) => ({
      point: sim.body.world(tire.local),
      velocity: sim.body.velocityAt(sim.body.world(tire.local)),
      radiusPx: 12,
      slip: tire.slip,
      paint: null,
    }));
    liquids.step(1 / 30, wheels);
    const smoke = [];
    emitVehicleTireEffects(
      vehicle,
      wheels,
      0,
      1 / 30,
      { x: -1, y: 0 },
      { x: 0, y: 0 },
      {
        zoom: 1,
        particlePoint: (point) => point,
        particleVelocity: (velocity) => velocity,
        spray(_vehicle, tireIndex, wheelIndex, point, direction, radius, amount, energy) {
          const wet = liquids.splatter(wheelIndex, point, direction, radius, amount, false, energy);
          assert.ok(wet, `${kind} accepts the rear tire spray`);
          assert.equal(tireIndex, wheelIndex);
          assert.equal(radius, wheels[wheelIndex].radiusPx);
          return wet;
        },
        smoke: (emission) => smoke.push(emission),
      },
    );
    assert.equal(sprays.length, 2, `${kind} splatters from both rear tires`);
    assert.ok(
      sprays.every(({ direction, amount }) => direction.x < -0.95 && amount > 0),
      `${kind} sprays behind the stationary vehicle`,
    );
    assert.ok(
      sprays.every(({ energy }) => energy >= 0.8 && energy <= 1.9),
      `${kind} uses the original spray energy range`,
    );
    assert.equal(smoke.length, 2);
    rear.forEach((tire, tireIndex) => {
      const dry = tireSmokeEmission(sim, tire, 1 / 30, { x: 0, y: 0 }, 1, (point) => point);
      assert.ok(dry);
      assert.ok(Math.abs(smoke[tireIndex].amount - dry.amount * 0.3) < 1e-9);
    });
    let seed = 7;
    const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const sample = sprays[0];
    const drops = liquidSpray(
      sample.point,
      sample.direction,
      sample.radius,
      128,
      sample.energy,
      liquidConfig[kind].thickness,
      random,
    );
    assert.ok(
      drops.some(
        (drop) =>
          drop.radius > sample.radius * 0.1 &&
          Math.hypot(drop.x - sample.point.x, drop.y - sample.point.y) > sample.radius * 5,
      ),
      `${kind} throws visible droplets rearward at useful distance`,
    );
  }
  sim.tick({ throttle: 1, brake: 0, steer: 0, action: false }, 1 / 120);
  assert.equal(sim.car.burnout, false, 'releasing the brake ends the burnout');
  vehicle.dispose();
});
