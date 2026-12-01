import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  ENGINE_PROFILES,
  VEHICLE_PRESETS,
} from '../packages/engine/src/vendor/engine-sim/profiles.js';
import { gearVehicle } from '../packages/engine/src/vendor/engine-sim/gearbox.js';
import { Drivetrain } from '../packages/engine/src/vendor/engine-sim/physics.js';

test('vehicle readout follows the drivetrain and game state', async () => {
  const [
    { vehicleReadout },
    { EngineAudio },
    { Simulation, v },
    { VehicleEntity },
    { vehiclePresets },
  ] = await Promise.all([
    import('../packages/browser/src/vehicle/vehicle-readout.ts'),
    import('../packages/engine/src/audio/engine-audio.ts'),
    import('../packages/engine/src/vehicle/simulation.ts'),
    import('../packages/engine/src/vehicle/vehicle-entity.ts'),
    import('../packages/engine/src/vehicle/presets.ts'),
  ]);
  const sim = new Simulation();
  sim.setPreset(vehiclePresets.porsche911997);
  const vehicle = new VehicleEntity('readout-test', sim);
  const audio = new EngineAudio(vehiclePresets.porsche911997, { masterVolume: 0 });
  assert.equal(vehicleReadout(vehicle, audio, 0).gear, 'N');
  assert.equal(vehicleReadout(vehicle, audio, 0).rpm, 0);
  const engine = ENGINE_PROFILES[vehiclePresets.porsche911997.sound.engineId];
  const profile = VEHICLE_PRESETS[vehiclePresets.porsche911997.sound.vehicleId];
  const physics = new Drivetrain(engine, gearVehicle(engine, profile));
  audio.engine = { physics };
  audio.ready = true;
  for (const [rpm, gear] of [
    [900, 1],
    [6500, 2],
    [4200, 3],
    [1200, 0],
  ]) {
    physics.we = (rpm * Math.PI * 2) / 60;
    physics.gear = gear;
    const data = vehicleReadout(vehicle, audio, 1234);
    assert.equal(data.rpm, physics.rpm, 'Readout must use the same RPM as the sound simulation');
    assert.equal(data.gear, gear || 'N', 'Readout must follow shifts and neutral');
    assert.equal(data.redlineRpm, physics.engine.redlineRpm);
  }
  sim.body.velocity = v(10, 0);
  sim.car.health = sim.car.maxHealth / 2;
  sim.car.statusEffects.apply('boost', {
    lifetime: { unit: 'seconds', amount: 3 },
    modifiers: {},
  });
  let data = vehicleReadout(vehicle, audio, 1234);
  assert.ok(Math.abs(data.speed - 22.36936) < 0.0001, 'World speed converts to MPH');
  assert.equal(data.hp / data.maxHp, 0.5);
  assert.equal('ammo' in data, false);
  assert.equal(data.points, 1234);
  assert.equal(vehicleReadout(vehicle, audio, 1234, 10000).totalPoints, 10000);
  assert.equal(vehicleReadout(vehicle, audio, 1234, 1905).maxPoints, 1905);
  assert.equal(vehicleReadout(vehicle, audio, 1234).maxPoints, 999999);
  assert.equal('effects' in data, false, 'status effects stay out of public readouts');
  assert.ok(sim.car.statusEffects.remaining('boost') > 0, 'gameplay status logic remains active');
  sim.car.statusEffects.advance(0, 4);
  assert.equal('effects' in vehicleReadout(vehicle, audio, 0), false);
});
