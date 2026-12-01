import { test } from 'vitest';
import assert from 'node:assert/strict';
test('lightning regressions', async () => {
  {
    const [
      { Simulation },
      { VehicleEntity },
      { vehiclePresets },
      { lightningDefaults, lightningRangeM, lightningTargetScore },
      { GameWorld },
      { EmptySceneGeometry },
      { CanvasScene },
      { connectWetFields, sampleWetGrid },
      { LiquidFire, igniteLiquidFire },
      { defineLiquid, liquidConfig, disposeLiquid },
      { DomCollisions },
      { rocketAreaImpact },
      { resolveCoreOptions },
      { GroundLiquids },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/vehicle/lightning.ts'),
      import('../packages/engine/src/game/game-world.ts'),
      import('../packages/engine/src/game/scene-geometry.ts'),
      import('../packages/engine/src/game/canvas/canvas-scene.ts'),
      import('../packages/engine/src/rendering/fluid/wet-connectivity.ts'),
      import('../packages/engine/src/rendering/fluid/liquid-fire.ts'),
      import('../packages/engine/src/physics/liquid/liquid-config.ts'),
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/physics/collision/area-impact.ts'),
      import('../packages/engine/src/playground/runtime-options.ts'),
      import('../packages/engine/src/rendering/fluid/ground-liquids.ts'),
    ]);
    const neutral = { throttle: 0, steer: 0, action: false };
    const createSim = () => {
      const sim = new Simulation();
      sim.setMode('car');
      sim.setPreset({ ...vehiclePresets.porsche911997, image: undefined });
      sim.barrier = false;
      return sim;
    };
    for (const fps of [30, 60, 120]) {
      const car = new VehicleEntity(`rate-${fps}`, createSim());
      car.setControls({ ...neutral, slots: [7] }, 'player');
      let shots = 0,
        first = 0;
      for (let i = 0; i < fps * 2; i++) {
        car.step(1 / fps, null);
        if (car.weapons.lightning.takeDischarge()) {
          shots++;
          first = (i + 1) / fps;
        }
      }
      assert.equal(shots, 1, 'Holding the tool repeatedly charges and discharges');
      assert(
        Math.abs(first - lightningDefaults.chargeSeconds) <= 1 / fps + 1e-7,
        'Charge duration is frame-rate independent',
      );
      car.dispose();
    }
    const car = new VehicleEntity('cancel', createSim());
    car.setControls({ ...neutral, slots: [7] }, 'player');
    for (let i = 0; i < 45; i++) car.step(1 / 120, null);
    assert(car.weapons.lightning.charging && car.weapons.lightning.charge > 0);
    const saved = car.captureState();
    car.setControls(neutral, 'player');
    car.step(0.1, null);
    assert.equal(car.weapons.lightning.charging, false);
    assert.equal(
      car.weapons.lightning.takeDischarge(),
      false,
      'Early release cancels rather than firing',
    );
    car.restoreState(saved);
    assert(car.weapons.lightning.charging, 'Mid-charge checkpoint restores progression');
    car.setControls({ ...neutral, slots: [7], ghost: true }, 'player');
    car.step(0.1, null);
    assert.equal(
      car.sim.lastInput.lightning,
      false,
      'Ghost policy suppresses lightning before charging',
    );
    car.setControls({ ...neutral, slots: [7] }, 'player', { toolsEnabled: false });
    car.step(0.1, null);
    assert.equal(
      car.weapons.lightning.charging,
      false,
      'A disabled lightning action cannot charge',
    );
    assert(
      !resolveCoreOptions({ toolsEnabled: false }).toolsEnabled,
      'SFW disables numbered tools',
    );
    car.reset();
    car.setControls(neutral, 'player');
    car.setControls({ ...neutral, slots: [7] }, 'player');
    let unlimitedShots = 0;
    for (let i = 0; i < 300; i++) {
      car.step(1 / 120, null);
      if (car.weapons.lightning.takeDischarge()) {
        unlimitedShots++;
        car.weapons.lightning.discharge([{ x: 20, y: 5 }]);
      }
    }
    assert.equal(unlimitedShots, 2, 'Unlimited reserves still retain a finite charge time');
    assert.equal(
      car.weapons.lightning.visual.phase,
      'discharged',
      'Beginning another unlimited charge cannot erase the return stroke before presentation',
    );
    assert.deepEqual(
      car.weapons.lightning.visual.target,
      { x: 20, y: 5 },
      'The return stroke retains its impact endpoint while the next charge begins',
    );
    car.dispose();
    const density = new Float32Array(64 * 64);
    // A winding wet strip, a dry gap, and a separate island inside the same field.
    for (let y = 4; y < 12; y++) for (let x = 0; x < 40; x++) density[y * 64 + x] = 1;
    for (let y = 8; y < 44; y++) for (let x = 32; x < 40; x++) density[y * 64 + x] = 1;
    for (let y = 48; y < 60; y++) for (let x = 48; x < 60; x++) density[y * 64 + x] = 1;
    const rect = { x: 0, y: 0, width: 64, height: 64 };
    const grid = sampleWetGrid(density, 64, rect);
    const connected = connectWetFields([grid], [{ x: 2, y: 6 }], 1);
    assert(connected.contains({ x: 36, y: 38 }), 'Conduction follows a bent wet path in one event');
    assert(
      !connected.contains({ x: 54, y: 54 }),
      'A disconnected island within the same texture does not conduct',
    );
    assert(
      !connected.contains({ x: 20, y: 30 }),
      'The dry interior of a bent path is never treated as water',
    );
    assert(connected.pathTo({ x: 36, y: 38 }).length > 4);
    assert(
      connected.intersects({ x: 35, y: 35, width: 20, height: 20 }),
      'An object intersecting water can be reached at its wet edge',
    );
    const fire = new LiquidFire(density, 64, rect, 12, 3.2, 28);
    igniteLiquidFire([fire], { x: 2, y: 6 }, 1, 0);
    for (let i = 0; i < fire.fuel.length; i++)
      assert.equal(
        Number.isFinite(fire.starts[i]),
        connected.contains(fire.point(i), 0),
        'Fire and electricity agree on connectivity',
      );
    const pools = new GroundLiquids();
    let fuelReads = 0;
    const oilField = {
      id: 1,
      kind: 'oil',
      center: { x: 32, y: 32 },
      pixelsPerMeter: 28,
      resolution: 64,
      extentM: 64 / 28,
      poured: 8,
      fluid: {
        captureFuel: () => {
          fuelReads++;
          return density;
        },
      },
    };
    pools.fields = [oilField];
    pools.igniteConducted(
      [
        { x: 2, y: 6 },
        { x: 54, y: 54 },
      ],
      1,
    );
    assert.equal(fuelReads, 1, 'A multi-contact electrical pulse snapshots each oil field once');
    assert(Number.isFinite(oilField.fire.starts[oilField.fire.indexAt({ x: 2, y: 6 })]));
    assert(
      Number.isFinite(oilField.fire.starts[oilField.fire.indexAt({ x: 54, y: 54 })]),
      'The same discharge can ignite separate flammable pools beside connected water',
    );
    const seam = sampleWetGrid(new Float32Array(16 * 16).fill(1), 16, {
      x: 40,
      y: 4,
      width: 16,
      height: 16,
    });
    assert(
      connectWetFields([grid, seam], [{ x: 2, y: 6 }], 1).contains({ x: 46, y: 6 }),
      'Wet neighboring patches connect across their seam',
    );
    assert(
      !connectWetFields(
        [
          grid,
          {
            ...seam,
            point: (i) => {
              const p = seam.point(i);
              return { x: p.x + 12, y: p.y };
            },
          },
        ],
        [{ x: 2, y: 6 }],
        1,
      ).contains({ x: 60, y: 6 }),
      'A real gap between patches blocks conduction',
    );
    assert.equal(liquidConfig.water.conductive, true);
    assert.equal(liquidConfig.oil.conductive, false);
    const insulated = defineLiquid('insulated-test', { base: 'water', conductive: false });
    const conductive = defineLiquid('conductive-test', { base: 'paint', conductive: true });
    assert.equal(liquidConfig[insulated.kind].conductive, false);
    assert.equal(liquidConfig[conductive.kind].conductive, true);
    assert.throws(
      () => defineLiquid('bad-conductivity', { base: 'water', conductive: 'yes' }),
      /boolean/,
    );
    disposeLiquid(insulated.kind);
    disposeLiquid(conductive.kind);
    const reachPreset = Object.values(vehiclePresets)[0];
    assert.equal(
      lightningRangeM(reachPreset, 1800, 30),
      20,
      'Default reach covers a third of the viewport width',
    );
    assert.equal(
      lightningRangeM(reachPreset, 900, 30),
      10,
      'Reach responds to the viewport instead of staying fixed',
    );
    assert.equal(
      lightningRangeM({ ...reachPreset, lightning: { rangeM: 7 } }, 1800, 30),
      7,
      'An explicit world-space range remains configurable',
    );
    const origin = { x: 0, y: 0 };
    assert(
      lightningTargetScore(origin, { x: 140, y: 0 }, 0, 1.5) <
        lightningTargetScore(origin, { x: -70, y: 0 }, 0, 1.5),
      'Forward targets beat moderately closer rear targets',
    );
    assert(
      lightningTargetScore(origin, { x: -10, y: 0 }, 0, 1.5) <
        lightningTargetScore(origin, { x: 140, y: 0 }, 0, 1.5),
      'A very close rear object remains eligible',
    );
    assert(
      lightningTargetScore(origin, { x: 0, y: -140 }, Math.PI / 2, 1.5) <
        lightningTargetScore(origin, { x: 0, y: 70 }, Math.PI / 2, 1.5),
      'Forward targeting follows the car heading in document coordinates',
    );
    assert.equal(
      lightningTargetScore(origin, { x: -70, y: 0 }, 0, 0),
      70,
      'Zero bias restores pure distance ordering',
    );
    const noop = () => {};
    const renderer = {
      bindVehicle: noop,
      resumeFollow: noop,
      documentScale: () => 28,
      documentPoint: ({ x, y }) => ({ x: x * 28, y: -y * 28 }),
      worldFromDocument: ({ x, y }) => ({ x: x / 28, y: -y / 28 }),
      carVisualOffset: () => ({ x: 0, y: 0 }),
      advanceEffects: noop,
      rocketFlightPosition: null,
      dispose: noop,
    };
    const audio = new Proxy(
      {
        rpm: 0,
        bolts: 0,
        playElectricBolt() {
          this.bolts++;
        },
      },
      { get: (t, k) => (k in t ? t[k] : noop) },
    );
    class Geometry extends EmptySceneGeometry {
      impacts = [];
      arcTargets(center, range) {
        return [
          { key: 'behind', point: { x: -70, y: 0 } },
          { key: 'far', point: { x: 180, y: 0 } },
          { key: 'near', point: { x: 140, y: 0 } },
        ].filter((t) => Math.hypot(t.point.x - center.x, t.point.y - center.y) <= range);
      }
      applyAreaImpact(point, profile) {
        this.impacts.push({ point, profile });
      }
    }
    const geometry = new Geometry();
    const sim = createSim(),
      world = new GameWorld(sim, renderer, { add: noop }, () => audio, false, geometry, {
        vehicleDestructible: false,
        toolsEnabled: true,
      });
    const targetSim = createSim();
    targetSim.body.position = { x: 0, y: 6 };
    targetSim.body.velocity = { x: 5, y: 0 };
    const target = world.spawnVehicle({
      id: 'target',
      sim: targetSim,
      control: { kind: 'parked' },
    });
    const farSim = createSim();
    farSim.body.position = { x: 30, y: 20 };
    const far = world.spawnVehicle({
      id: 'far',
      sim: farSim,
      control: { kind: 'parked' },
    });
    let beforeSpeed = 0;
    world.step({ controls: neutral, userDriven: true }, 1 / 120);
    for (let i = 0; i < 145; i++) {
      const before = target.sim.body.velocity.x;
      world.step({ controls: { ...neutral, slots: [7] }, userDriven: true }, 1 / 120);
      if (target.sim.car.statusEffects.remaining('electrified') > 3.99) {
        beforeSpeed = before;
        break;
      }
    }
    assert(beforeSpeed > 0);
    assert(
      target.sim.body.velocity.x <= beforeSpeed * 0.51,
      'Discharge immediately halves current vehicle speed',
    );
    assert.equal(target.sim.car.statusEffects.factor('speed'), 0.5);
    assert.equal(
      target.sim.car.health,
      target.sim.car.maxHealth,
      'The SFW shock does not burn or explode vehicles',
    );
    assert.equal(
      far.sim.car.statusEffects.remaining('electrified'),
      0,
      'Dry vehicles outside range are not hit',
    );
    assert.equal(geometry.impacts.length, 1);
    assert.equal(audio.bolts, 1, 'a completed discharge plays one synthetic bolt');
    assert.deepEqual(
      geometry.impacts[0].point,
      { x: 140, y: 0 },
      'The closest forward object wins over a closer rear object, independent of discovery order',
    );
    assert.equal(geometry.impacts[0].profile.ignite, true);
    assert.deepEqual(
      geometry.impacts[0].profile.impulseDirection,
      { x: 1, y: 0 },
      'The strike carries its travel direction into the shared impact response',
    );
    const effects = target.sim.car.statusEffects;
    effects.advance(0, 3.5);
    assert.equal(
      effects.factor('speed'),
      0.5,
      'A constant status does not silently ramp back during the debuff',
    );
    effects.advance(0, 1);
    assert.equal(effects.factor('speed'), 1, 'The slow expires cleanly');
    world.dispose();
    // Use the real fixed-step world with a sampled conductive footprint as the GPU boundary.
    const wetDensity = new Float32Array(128 * 128);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 128; x++) wetDensity[y * 128 + x] = 1;
    const waterGrid = sampleWetGrid(wetDensity, 128, { x: 0, y: -16, width: 1024, height: 1024 });
    let reads = 0;
    const waterRenderer = {
      ...renderer,
      conductLightning: (sources, radius) => {
        reads++;
        return connectWetFields([waterGrid], sources, radius);
      },
    };
    class WetGeometry extends EmptySceneGeometry {
      impacts = [];
      arcTargets(center, range) {
        return [
          { key: 'remote', point: { x: 600, y: 0 } },
          { key: 'dry', point: { x: 600, y: 200 } },
        ].filter((t) => Math.hypot(t.point.x - center.x, t.point.y - center.y) <= range);
      }
      applyAreaImpact(point) {
        this.impacts.push(point);
      }
    }
    const wetGeometry = new WetGeometry();
    const wetWorld = new GameWorld(
      createSim(),
      waterRenderer,
      { add: noop },
      () => audio,
      false,
      wetGeometry,
    );
    const wetSim = createSim();
    wetSim.body.position = { x: 22, y: 0 };
    const wetCar = wetWorld.spawnVehicle({
      id: 'wet-car',
      sim: wetSim,
      control: { kind: 'parked' },
    });
    const drySim = createSim();
    drySim.body.position = { x: 22, y: -7 };
    const dryCar = wetWorld.spawnVehicle({
      id: 'dry-car',
      sim: drySim,
      control: { kind: 'parked' },
    });
    for (let i = 0; i < 145; i++)
      wetWorld.step({ controls: { ...neutral, slots: [7] }, userDriven: true }, 1 / 120);
    assert.equal(reads, 1, 'Water is sampled once at discharge, never on charging frames');
    assert(
      wetCar.sim.car.statusEffects.remaining('electrified') > 0,
      'Connected water electrifies a vehicle beyond the original radius immediately',
    );
    assert.equal(
      dryCar.sim.car.statusEffects.remaining('electrified'),
      0,
      'A dry vehicle beside the network stays unaffected',
    );
    assert.deepEqual(
      wetGeometry.impacts,
      [{ x: 600, y: 0 }],
      'Only the connected wet object receives the remote area response',
    );
    wetWorld.dispose();
    const scene = new CanvasScene({
      version: 1,
      spawn: { position: { x: 0, y: 0 } },
      objects: [
        {
          id: 'logo',
          position: { x: 4, y: 0 },
          shape: { type: 'rectangle', width: 2, height: 2 },
          burnable: true,
        },
        {
          id: 'crate',
          position: { x: 4, y: 2 },
          shape: { type: 'rectangle', width: 1, height: 1 },
          breakable: { health: 200 },
        },
      ],
    });
    const impacted = new Set();
    const impact = { ...rocketAreaImpact(), damage: 30, radiusPx: 100 };
    scene.applyAreaImpact({ x: 112, y: 0 }, impact, impacted);
    const health = scene.getObject('crate').health;
    scene.applyAreaImpact({ x: 112, y: 0 }, impact, impacted);
    assert.equal(
      scene.getObject('crate').health,
      health,
      'Overlapping conducted impacts cannot multiply damage to the same object',
    );
    assert.equal(
      scene.getObject('logo').burnStage,
      'burning',
      'Area ignition enters the ordinary burn lifecycle',
    );
    scene.destroy();
    const glyph = {
      base: { x: 40, y: 0, width: 20, height: 20 },
      ink: { x: 40, y: 0, width: 20, height: 20 },
      offset: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      angle: 0,
      spin: 0,
      detached: false,
      impactCooldown: 0,
      character: 'P',
      range: {},
    };
    const dom = Object.create(DomCollisions.prototype);
    Object.assign(dom, {
      runs: [{ kind: 'pushable', glyphs: [glyph] }],
      combustibles: new Map(),
      artworkFire: { burning: new Map(), flameExposure: new Map() },
      ignitedRoots: new Set(),
    });
    assert.equal(
      dom.arcTargets({ x: 0, y: 10 }, 60).length,
      1,
      'Pushable artwork is a lightning target',
    );
    dom.applyAreaImpact({ x: 38, y: 10 }, { ...rocketAreaImpact(), ignite: false });
    assert(
      glyph.detached && Math.hypot(glyph.velocity.x, glyph.velocity.y) > 0,
      'Lightning and rockets share the pushable impulse response',
    );
    const movable = {
      ...glyph,
      breakable: false,
      burnable: false,
      detached: false,
      velocity: { x: 0, y: 0 },
      offset: { x: 0, y: 0 },
      spin: 0,
    };
    dom.runs = [{ kind: 'pushable', glyphs: [movable] }];
    dom.applyAreaImpact(
      { x: 50, y: 10 },
      { ...rocketAreaImpact(), damage: 0, ignite: false, impulseDirection: { x: 8, y: 0 } },
    );
    assert(
      movable.detached && movable.velocity.x > 100,
      'An unbreakable pushable receives a substantial lightning shove',
    );
    assert.equal(
      movable.velocity.y,
      0,
      'A center hit follows bolt travel instead of picking a random direction',
    );
    const passive = {
      ...movable,
      detached: false,
      velocity: { x: 0, y: 0 },
      offset: { x: 0, y: 0 },
      spin: 0,
    };
    dom.runs = [{ kind: 'pushable', glyphs: [passive] }];
    dom.applyAreaImpact(
      { x: 50, y: 10 },
      {
        ...rocketAreaImpact(),
        damage: 0,
        ignite: false,
        impulse: 0,
        impulseDirection: { x: 1, y: 0 },
      },
    );
    assert.equal(passive.detached, false, 'Configuring zero impulse keeps pushables still');
    assert.deepEqual(passive.velocity, { x: 0, y: 0 });
    console.log(
      'Lightning passed: depletion/cancellation, 30/60/120Hz, policy/SFW, unlimited ammo, checkpoints, targeting, half-speed status/expiry, shared area effects and wet-path/seam/dry-gap conductivity.',
    );
  }
});
