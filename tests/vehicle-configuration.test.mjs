import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('every built-in vehicle has a distinct playable engine profile and category', async () => {
  const [{ vehiclePresets, vehicleCategories }, { ENGINE_PROFILES }, { vehicleImageFootprint }] =
    await Promise.all([
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/vendor/engine-sim/profiles.js'),
      import('../packages/engine/src/vehicle/image-footprint.ts'),
    ]);
  const vehicles = Object.values(vehiclePresets);
  assert.equal(vehicles.length, 16);
  assert.equal(new Set(vehicles.map((vehicle) => vehicle.id)).size, vehicles.length);
  assert.equal(new Set(vehicles.map((vehicle) => vehicle.sound.engineId)).size, vehicles.length);
  for (const vehicle of vehicles) {
    assert(vehicle.sound.engineId in ENGINE_PROFILES, `${vehicle.name}: unknown engine profile`);
    assert(vehicleCategories.includes(vehicle.category), `${vehicle.name}: unknown category`);
    assert(vehicle.image?.src, `${vehicle.name}: missing sprite`);
    const crop = vehicle.image.crop;
    assert(crop, `${vehicle.name}: missing visible-content crop`);
    assert(crop.x >= 0 && crop.y >= 0 && crop.width > 0 && crop.height > 0);
    assert(crop.x + crop.width <= 1 && crop.y + crop.height <= 1);
    const footprint = vehicleImageFootprint(vehicle, 887, 444);
    const scale = vehicle.image.scale ?? 1;
    assert.ok(
      Math.abs(footprint.widthM * vehicle.image.bodyWidthRatio - vehicle.geometry.widthM * scale) <
        1e-10,
    );
    assert.ok(
      Math.abs(
        footprint.lengthM / footprint.source.width - footprint.widthM / footprint.source.height,
      ) < 1e-10,
    );
  }
});

test('vehicle configuration regressions', async () => {
  const previousDocument = globalThis.document;
  vi.stubGlobal('document', { hidden: true });
  try {
    const [{ GameWorld }, { Simulation }, { vehiclePresets }] = await Promise.all([
      import('../packages/engine/src/game/game-world.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const sounds = [];
    const masks = [];
    let resetDamage = 0;
    let preparationFailure = false;
    const renderer = {
      bindVehicle() {},
      resetVehicleDamage() {
        resetDamage++;
      },
      render() {},
      dispose() {},
    };
    const geometry = {
      setEvents() {},
      prepare(preset) {
        if (preparationFailure) throw new Error('Artwork preparation failed');
        masks.push(preset.id);
      },
      destroy() {},
    };
    const sound = {
      setTimeScale() {},
      setPreset(preset) {
        sounds.push(preset.id);
      },
    };
    const sim = new Simulation();
    sim.setMode('car');
    sim.setPreset(vehiclePresets.porsche911997);
    sim.body.position = { x: 12, y: 8 };
    sim.body.velocity = { x: 3, y: 2 };
    sim.body.angle = 0.6;
    const pose = structuredClone({
      position: sim.body.position,
      velocity: sim.body.velocity,
      angle: sim.body.angle,
    });
    const world = new GameWorld(sim, renderer, {}, () => sound, false, geometry);
    const supra = vehiclePresets.toyotaSupraA80;
    assert.equal(
      world.configureVehicle('player', {
        preset: supra,
        appearance: 'dark',
        slots: { 1: { action: 'eject', liquid: 'mud' } },
      }),
      true,
    );
    assert.equal(world.playerVehicle.sim.car.preset, supra);
    assert.equal(sounds.at(-1), supra.id, 'the same command projects the selected sound preset');
    assert.equal(masks.at(-1), supra.id, 'the same command prepares matching collision artwork');
    assert.equal(resetDamage, 1, 'changing the preset resets presentation damage once');
    assert.equal(world.playerVehicle.appearance, 'dark');
    assert.equal(world.playerVehicle.slots[1].liquid, 'mud');
    assert.deepEqual(
      { position: sim.body.position, velocity: sim.body.velocity, angle: sim.body.angle },
      pose,
      'configuration retains motion and placement',
    );
    const before = {
      preset: sim.car.preset,
      appearance: world.playerVehicle.appearance,
      slots: world.playerVehicle.slots,
    };
    for (const invalid of [
      {
        preset: vehiclePresets.porsche911997,
        appearance: 'light',
        slots: { 1: { action: 'eject', liquid: 'missing-liquid' } },
      },
      {
        preset: vehiclePresets.porsche911997,
        appearance: 'light',
        slots: { 1: { action: 'rocket', liquid: 'oil' } },
      },
      { preset: vehiclePresets.porsche911997, appearance: 'unknown' },
    ]) {
      assert.throws(() => world.configureVehicle('player', invalid));
      assert.equal(sim.car.preset, before.preset, 'rejection preserves the physical preset');
      assert.equal(world.playerVehicle.appearance, before.appearance);
      assert.equal(
        world.playerVehicle.slots,
        before.slots,
        'rejection preserves action assignment',
      );
      assert.equal(sounds.length, 1, 'rejection cannot project a different engine sound');
    }
    preparationFailure = true;
    assert.throws(
      () =>
        world.configureVehicle('player', {
          preset: vehiclePresets.porsche911997,
          appearance: 'light',
        }),
      /preparation/,
    );
    assert.equal(sim.car.preset, supra, 'failed preparation cannot replace the live car');
    preparationFailure = false;
    world.configureVehicle('player', { appearance: 'light' });
    assert.equal(sounds.length, 1, 'appearance-only edits do not restart sound');
    assert.equal(resetDamage, 1, 'appearance-only edits do not erase visual damage');
    // Presentation also observes focus changes/restored entities that did not issue a new command.
    sim.setPreset(vehiclePresets.porsche911997);
    world.present(0, 0, { throttle: 0, steer: 0, action: false }, false, false, 0);
    assert.equal(sounds.at(-1), vehiclePresets.porsche911997.id);
    assert.equal(masks.at(-1), vehiclePresets.porsche911997.id);
    world.dispose();
    console.log(
      'Vehicle configuration passed: physical/audio/collision projection, pose retention, atomic validation and preparation, lightweight appearance updates.',
    );
  } finally {
    if (previousDocument) vi.stubGlobal('document', previousDocument);
    else delete globalThis.document;
  }
});
