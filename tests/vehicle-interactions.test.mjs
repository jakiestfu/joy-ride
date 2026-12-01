import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('vehicle interactions regressions', async () => {
  {
    const [{ GameWorld }, { Simulation }, { applyVehicleLiquidContacts }] = await Promise.all([
      import('../packages/engine/src/game/game-world.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/rendering/vehicle/vehicle-liquid-contact.ts'),
    ]);
    vi.stubGlobal(
      'MutationObserver',
      globalThis.MutationObserver ??
        class {
          observe() {}
          disconnect() {}
        },
    );
    vi.stubGlobal('document', globalThis.document ?? { hidden: true, createElement: () => ({}) });
    const recorded = [];
    const renderer = {
      resumeFollow: () => {},
      bindVehicle: () => {},
      documentScale: () => 100,
      documentPoint: ({ x, y }) => ({ x: x * 100, y: -y * 100 }),
      worldFromDocument: ({ x, y }) => ({ x: x / 100, y: -y / 100 }),
      carVisualOffset: () => ({ x: 0, y: 0 }),
      advanceEffects: (...args) => recorded.push(args),
      emitRocketExplosion: () => {},
      emitRocketExplosionShake: () => {},
      emitSparks: () => {},
      emitCrashShake: () => {},
      dispose: () => {},
      rocketFlightPosition: null,
    };
    const audio = {
      setPreset: () => {},
      rpm: null,
      playCrash: () => {},
      setRocketFlightProximity: () => {},
      setBurningFireProximity: () => {},
    };
    const player = new Simulation();
    player.barrier = false;
    const world = new GameWorld(player, renderer, { add: () => {} }, () => audio, false);
    const target = new Simulation();
    target.barrier = false;
    target.body.position.x = 5;
    const targetEntity = world.spawnVehicle({
      id: 'target',
      sim: target,
      control: { kind: 'parked' },
    });
    assert.equal(world.cameraVehicle.id, 'player', 'the camera follows the player');
    const nearby = new Simulation();
    nearby.barrier = false;
    nearby.body.position = { x: 5, y: 0.7 };
    const nearbyEntity = world.spawnVehicle({
      id: 'nearby',
      sim: nearby,
      control: { kind: 'parked' },
    });
    const impactShape = {
      center: { x: 0, y: 0 },
      forward: { x: 1, y: 0 },
      side: { x: 0, y: 1 },
      halfLength: 2,
      halfWidth: 1,
    };
    const dent = (vehicle) =>
      vehicle.damage.hit({ x: 200, y: 0 }, { x: -1, y: 0 }, impactShape, 20, 100);
    world.setDeformationEnabled(false);
    assert.equal(dent(targetEntity), false, 'deformation setting applies to parked vehicles');
    world.setDeformationEnabled(true);
    assert.equal(dent(targetEntity), true, 'parked vehicle can deform when enabled');
    targetEntity.damage.reset();
    assert.equal(dent(nearbyEntity), true, 'other parked vehicles can deform too');
    nearbyEntity.damage.reset();
    world.collisions.vehicleMask = () => ({
      lengthM: 3,
      widthM: 1.5,
      alpha: { columns: 6, rows: 3, solid: new Uint8Array(18).fill(1) },
    });
    let objectPoint = { x: 650, y: 0 };
    let objectBulletHits = 0;
    let objectRocketHits = 0;
    world.collisions.projectileHit = () => ({ point: objectPoint, kind: 'wall' });
    world.collisions.bulletImpact = () => {
      objectBulletHits++;
      return objectPoint;
    };
    world.collisions.rocketImpact = () => {
      objectRocketHits++;
      return objectPoint;
    };
    const from = { x: 230, y: 0 };
    const to = { x: 800, y: 0 };
    const beforeBullet = target.car.health;
    const bulletPoint = world.bulletCollision(world.primaryVehicle, from, to, 4);
    assert.ok(bulletPoint && bulletPoint.x < 650, 'bullet hits car before the wall');
    assert.ok(target.car.health < beforeBullet, 'bullet damages parked vehicle');
    assert.equal(objectBulletHits, 0, 'wall behind car remains untouched');
    targetEntity.setControls(
      { throttle: 0, steer: 0, action: false, ghost: true, machineGun: true, boost: true },
      'scripted',
    );
    assert.equal(targetEntity.isGhost, true, 'held ghost input phases an individual vehicle');
    assert.equal(targetEntity.controls.machineGun, false, 'ghost mode suspends weapon fire');
    assert.equal(targetEntity.controls.boost, false, 'ghost mode suspends held boost');
    const ghostMotion = new Simulation();
    ghostMotion.barrier = false;
    for (let frame = 0; frame < 60; frame++)
      ghostMotion.tick({ throttle: 1, steer: 0, action: false, ghost: true }, 1 / 60, null);
    assert.ok(
      Math.hypot(ghostMotion.body.velocity.x, ghostMotion.body.velocity.y) > 3,
      'ghost vehicle accelerates under its usual driving controls',
    );
    const ghostCheckpoint = targetEntity.captureState();
    const ghostHealth = target.car.health;
    world.bulletCollision(world.primaryVehicle, from, to, 4);
    assert.equal(target.car.health, ghostHealth, 'projectiles pass through ghost vehicles');
    targetEntity.setControls({ throttle: 0, steer: 0, action: false }, 'scripted');
    targetEntity.restoreState(ghostCheckpoint);
    assert.equal(targetEntity.isGhost, true, 'checkpoint restores phasing state');
    targetEntity.setControls({ throttle: 0, steer: 0, action: false }, 'scripted');
    objectPoint = { x: 270, y: 0 };
    const beforeWall = target.car.health;
    world.bulletCollision(world.primaryVehicle, from, to, 4);
    assert.equal(objectBulletHits, 1, 'nearer wall receives bullet');
    assert.equal(target.car.health, beforeWall, 'wall shields car');
    objectPoint = { x: 650, y: 0 };
    nearby.body.position = { x: 3.5, y: 0.85 };
    const beforeRocket = target.car.health;
    const beforeSplash = nearby.car.health;
    const rocketPoint = world.rocketCollision(world.primaryVehicle, from, to, 5);
    assert.ok(rocketPoint && rocketPoint.x < 650, 'rocket explodes on car');
    assert.ok(target.car.health < beforeRocket, 'rocket damages direct target');
    assert.ok(nearby.car.health < beforeSplash, 'rocket splash damages nearby car');
    assert.equal(objectRocketHits, 0, 'rocket does not also damage wall behind car');
    const beforeFlame = target.car.health;
    world.flameContact(world.primaryVehicle, from, to, 6, 0.1);
    assert.ok(target.car.health < beforeFlame, 'flamethrower damages car by exposure time');
    const afterFirstJet = target.car.health;
    world.flameContact(world.primaryVehicle, from, to, 6, 0.1);
    assert.equal(
      target.car.health,
      afterFirstJet,
      'multiple flame jets share a per-step damage cap',
    );
    const wheels = target.car.tires.map(() => ({ x: 0, y: 0 }));
    const oil = { materials: ['oil'], paint: null, paints: [], splashFieldId: 1 };
    const water = { materials: ['water'], paint: null, paints: [], splashFieldId: 2 };
    applyVehicleLiquidContacts(
      targetEntity,
      [oil, null, null, null],
      wheels,
      1 / 120,
      100,
      false,
      true,
    );
    assert.ok(target.car.oilGripFactorFor(0) < 1, 'parked tire loses traction in oil');
    assert.equal(target.car.oilGripFactorFor(1), 1, 'only contacted tire gets slick');
    applyVehicleLiquidContacts(targetEntity, [water], wheels, 1 / 120, 100, false, true);
    assert.equal(target.car.oilGripFactorFor(0), 1, 'water washes the contacted parked tire');
    const red = { color: '#f00', opacity: 1, distanceM: 10 };
    applyVehicleLiquidContacts(targetEntity, [], wheels, 1 / 120, 100, true, true, [red]);
    const marksBeforeGhost = targetEntity.tirePaint.totalMarks;
    targetEntity.setControls({ throttle: 1, steer: 1, action: true, ghost: true }, 'scripted');
    applyVehicleLiquidContacts(
      targetEntity,
      [oil],
      wheels.map(() => ({ x: 200, y: 0 })),
      1 / 120,
      100,
      true,
      true,
      [{ color: '#00f', opacity: 1, distanceM: 10 }],
    );
    assert.equal(targetEntity.tirePaint.totalMarks, marksBeforeGhost, 'ghost tires leave no paint');
    assert.equal(target.car.oilGripFactorFor(0), 1, 'ghost tires do not pick up oil');
    targetEntity.setControls({ throttle: 0, steer: 0, action: false }, 'scripted');
    applyVehicleLiquidContacts(
      targetEntity,
      [],
      wheels.map(() => ({ x: 200, y: 0 })),
      1 / 120,
      100,
      true,
      true,
    );
    const nextMark = targetEntity.tirePaint.marks.at(-1);
    assert.equal(nextMark.from.x, nextMark.point.x, 'paint ribbon does not bridge ghost travel');
    world.collisions.beginStep = () => {};
    const intangibleFlags = [];
    world.collisions.stepVehicle = (...args) => intangibleFlags.push(args[5]);
    world.collisions.endStep = () => {};
    world.collisions.tirePaintAt = () => [];
    world.collisions.wallRects = () => [];
    world.collisions.burningProximity = () => 0;
    world.step({}, 1 / 120);
    assert.deepEqual(
      recorded.at(-1)[2].companions.map((vehicle) => vehicle.id),
      [targetEntity.id, nearbyEntity.id],
      'one shared effects pass receives both companion vehicles',
    );
    world.step(
      { controls: { throttle: 0, steer: 0, action: false, ghost: true }, userDriven: true },
      1 / 120,
    );
    assert.equal(intangibleFlags.at(-3), true, 'ghost skips page objects for the player car');
    assert.deepEqual(intangibleFlags.slice(-2), [false, false], 'other vehicles retain contacts');
    world.overlay = true;
    renderer.followDocument = () => true;
    player.barrier = true;
    target.barrier = true;
    target.body.velocity.x = 3;
    const viewportWalls = new Map();
    world.collisions.stepVehicle = (_sim, _renderer, walls, _damage, id) =>
      viewportWalls.set(id, walls);
    world.step({}, 1 / 120);
    assert.equal(
      viewportWalls.get('player'),
      false,
      'a stationary player does not move viewport walls',
    );
    assert.equal(viewportWalls.get('target'), false, 'parked cars never own the camera viewport');
    world.dispose();
    const fast = new Simulation();
    fast.barrier = false;
    fast.body.velocity.x = 60;
    const sweptWorld = new GameWorld(fast, renderer, { add: () => {} }, () => audio, false);
    const sampled = [];
    sweptWorld.collisions.beginStep = () => {};
    sweptWorld.collisions.stepVehicle = (sim) => {
      sampled.push(sim.body.position.x);
      if (sim.body.position.x >= 2 && sim.body.position.x <= 3) sim.body.position.x = 2;
    };
    sweptWorld.collisions.endStep = () => {};
    sweptWorld.collisions.vehicleMask = world.collisions.vehicleMask;
    sweptWorld.collisions.tirePaintAt = () => [];
    sweptWorld.collisions.wallRects = () => [];
    sweptWorld.collisions.burningProximity = () => 0;
    sweptWorld.step({}, 0.1);
    assert.ok(sampled.length > 1, 'fast car checks intermediate positions');
    assert.ok(fast.body.position.x <= 2.01, 'fast car stops at thin obstacle');
    sweptWorld.dispose();
    console.log('Vehicle weapons, liquid traction, water wash, and shared effects pass passed.');
  }
});
