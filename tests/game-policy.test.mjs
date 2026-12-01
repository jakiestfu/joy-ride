import { test } from 'vitest';
import assert from 'node:assert/strict';
test('game policy regressions', async () => {
  {
    const [
      { dialogTabs },
      { GameWorld },
      { Simulation },
      { vehiclePresets },
      { vehicleTools, availableVehicleTools, filterVehicleToolControls },
      { defaultDriveSettings, sfwRuntimeOptions, updateRuntimeOptions, resolveCoreOptions },
    ] = await Promise.all([
      import('../packages/engine/src/options/catalog.ts'),
      import('../packages/engine/src/game/game-world.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/vehicle/tools.ts'),
      import('../packages/engine/src/playground/runtime-options.ts'),
    ]);
    assert.deepEqual(
      dialogTabs,
      ['vehicle', 'objects', 'weapons', 'controls', 'settings', 'embed', 'documentation'],
      'one canonical tab order for the dialog and configuration UI',
    );
    assert.deepEqual(resolveCoreOptions().vehicleTabs, dialogTabs);
    const sfw = updateRuntimeOptions(defaultDriveSettings, sfwRuntimeOptions);
    const passive = resolveCoreOptions(sfw);
    for (const key of ['showLogo', 'showGithub', 'vehicleDestructible'])
      assert.equal(passive[key], false, `${key} defaults off in SFW mode`);
    assert.equal(passive.accentColor, '#000000');
    assert.deepEqual(passive.vehicleTabs, ['vehicle', 'controls']);
    assert.equal(passive.toolsEnabled, false);
    assert.equal(passive.showVehicleNames, false);
    const safeTools = availableVehicleTools(undefined, passive.toolsEnabled);
    assert.deepEqual(
      safeTools.map(({ id, keys }) => ({ id, keys })),
      [{ id: 'boost', keys: ['Shift'] }],
    );
    assert.ok(vehicleTools.every((tool) => !('sfw' in tool)));
    assert.ok(availableVehicleTools().some((tool) => tool.id === 'machineGun'));
    const unmodified = {
      throttle: 1,
      steer: 0,
      action: false,
      flamethrower: true,
      machineGun: true,
      boost: true,
    };
    const filtered = filterVehicleToolControls(unmodified, passive.toolsEnabled);
    assert.equal(filtered.flamethrower, false);
    assert.equal(filtered.machineGun, false);
    assert.equal(filtered.boost, true, 'Disabling tools leaves boost available');
    assert.equal(unmodified.machineGun, true, 'Tool filtering never mutates host/recorded input');
    assert.equal(resolveCoreOptions().showLogo, true, 'Ordinary dialogs retain their logo');
    assert.equal('splatter' in resolveCoreOptions(), false, 'Paint is independent of game options');
    assert.equal(resolveCoreOptions().vehicleDestructible, true);
    const overridden = resolveCoreOptions({
      ...sfw,
      showLogo: true,
      accentColor: '#654321',
      vehicleDestructible: true,
      vehicleTabs: ['vehicle', 'settings'],
    });
    assert.equal(overridden.accentColor, '#654321');
    assert.throws(() => resolveCoreOptions({ accentColor: 'purple' }), /Accent color/);
    assert.equal(overridden.showLogo, true);
    assert.equal(overridden.vehicleDestructible, true);
    assert.deepEqual(overridden.vehicleTabs, ['vehicle', 'settings']);
    passive.vehicleTabs.push('weapons');
    assert.deepEqual(
      resolveCoreOptions(sfw).vehicleTabs,
      ['vehicle', 'controls'],
      'Resolved arrays are independent',
    );
    const noop = () => {};
    const renderer = {
      bindVehicle: noop,
      resumeFollow: noop,
      documentScale: () => 100,
      documentPoint: ({ x, y }) => ({ x: x * 100, y: -y * 100 }),
      worldFromDocument: ({ x, y }) => ({ x: x / 100, y: -y / 100 }),
      carVisualOffset: () => ({ x: 0, y: 0 }),
      advanceEffects: noop,
      rocketFlightPosition: null,
      captureState: () => ({ dispose: noop }),
      restoreState: noop,
      dispose: noop,
    };
    const audio = {
      rpm: 0,
      setPreset: noop,
      setRocketFlightProximity: noop,
      setBurningFireProximity: noop,
    };
    const sim = new Simulation();
    sim.setPreset({ ...vehiclePresets.porsche911997, image: undefined });
    sim.barrier = false;
    const world = new GameWorld(
      sim,
      renderer,
      {
        add: noop,
        captureState: () => ({}),
        restoreState: noop,
      },
      () => audio,
      false,
      undefined,
      sfw,
    );
    try {
      const car = world.primaryVehicle;
      const health = sim.car.health;
      for (let i = 0; i < 20; i++) sim.car.takeImpact(80);
      sim.car.damage(100000); // The same entry point used by bullets, flames and explosions.
      assert.equal(
        sim.car.health,
        health,
        'Crashes and weapon damage cannot reduce protected health',
      );
      assert.equal(sim.car.stage, 'intact');
      assert.equal(
        car.advanceBurn(10),
        null,
        'Protected vehicles never emit damage smoke/fire/blasts',
      );
      assert.equal(car.lifecycleState, 'drivable');
      assert.equal(
        car.damage.hit(
          { x: 200, y: 0 },
          { x: -1, y: 0 },
          {
            center: { x: 0, y: 0 },
            forward: { x: 1, y: 0 },
            side: { x: 0, y: 1 },
            halfLength: 2,
            halfWidth: 1,
          },
          20,
          100,
        ),
        true,
        'Protection leaves visual body deformation enabled',
      );
      car.setPreset(sim.car.preset);
      car.reset();
      assert.equal(sim.car.destructible, false, 'Preset changes and resets preserve protection');
      const checkpoint = world.saveState();
      const controls = {
        throttle: 1,
        steer: 0,
        action: false,
        machineGun: true,
        flamethrower: true,
        rocket: true,
        eject: true,
        boost: true,
      };
      world.step({ controls, userDriven: true }, 1 / 120);
      assert.equal(sim.lastInput.throttle, 1, 'Driving remains available');
      assert.equal(
        sim.lastInput.boost,
        true,
        'World policy keeps boost available with tools disabled',
      );
      assert.equal(sim.lastInput.flamethrower, false, 'SFW blocks the flame tool');
      assert.equal(sim.lastInput.eject, false, 'SFW blocks liquid emission');
      for (const key of ['machineGun', 'rocket'])
        assert.equal(sim.lastInput[key], false, `SFW blocks ${key} through the shared input path`);
      world.setToolsEnabled(true);
      world.step({ controls, userDriven: true }, 1 / 120);
      assert.equal(sim.lastInput.flamethrower, true, 'enabling tools restores all tool input');
      world.setVehicleDestructible(true);
      sim.car.damage(100000);
      assert.equal(sim.car.stage, 'exploded', 'An explicit override restores normal destruction');
      world.setVehicleDestructible(false);
      assert.equal(
        sim.car.health,
        sim.car.maxHealth,
        'Disabling destruction heals an already damaged car',
      );
      assert.equal(car.lifecycleState, 'drivable');
      world.restoreState(checkpoint);
      world.step({ controls, userDriven: true }, 1 / 120);
      assert.equal(sim.lastInput.rocket, false, 'Checkpoint restore retains the game policy');
      assert.equal(sim.lastInput.flamethrower, false, 'Checkpoint restore retains the tool switch');
      assert.equal(sim.car.destructible, false);
      checkpoint.dispose();
      const companion = new Simulation();
      companion.setPreset({ ...sim.car.preset, image: undefined });
      companion.barrier = false;
      companion.body.position.x = 50;
      const spawned = world.spawnVehicle({
        id: 'companion',
        sim: companion,
        control: {
          kind: 'parked',
        },
      });
      assert.equal(spawned.sim.car.destructible, false, 'Later vehicles inherit world protection');
      world.step({ controls, userDriven: true }, 1 / 120);
      assert.equal(spawned.sim.lastInput.flamethrower, false, 'parked cars receive no tool input');
      assert.equal(
        spawned.sim.lastInput.machineGun,
        false,
        'parked cars cannot bypass the shared tool policy',
      );
      assert.equal(spawned.sim.lastInput.rocket, false);
    } finally {
      world.dispose();
    }
    console.log(
      'Game policy passed: shared defaults, independent options, vehicle protection, deformation, weapon input, resets, checkpoints and spawned cars.',
    );
  }
});
