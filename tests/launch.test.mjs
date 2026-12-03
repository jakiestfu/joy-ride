import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  ENGINE_PROFILES,
  VEHICLE_PRESETS,
} from '../packages/engine/src/vendor/engine-sim/profiles.js';
import { gearVehicle } from '../packages/engine/src/vendor/engine-sim/gearbox.js';
import { Drivetrain } from '../packages/engine/src/vendor/engine-sim/physics.js';
test('launch regressions', async () => {
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
  };
  const runFor = (sim, controls, seconds) => {
    for (let i = 0; i < Math.ceil(seconds * 120); i++) sim.tick(controls, 1 / 120, null);
  };
  {
    const [
      { Simulation, magnitude, v },
      { vehiclePresets },
      { VehicleEntity },
      { TireFire },
      { parseVehiclePreset },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/rendering/fire/tire-fire.ts'),
      import('../packages/engine/src/vehicle/catalog.ts'),
    ]);
    const portable = structuredClone(vehiclePresets.porsche911997);
    check(
      parseVehiclePreset(portable).launch.chargedSpinSeconds === portable.launch.chargedSpinSeconds,
      'current saved vehicle launch tuning must retain its charged spin duration',
    );
    const retired = structuredClone(portable);
    retired.launch.fireTrailSeconds = retired.launch.chargedSpinSeconds;
    delete retired.launch.chargedSpinSeconds;
    assert.throws(() => parseVehiclePreset(retired), 'retired launch tuning must not be migrated');
    for (const preset of Object.values(vehiclePresets)) {
      check(
        ['left', 'right', 'center', 'left-right'].includes(preset.exhaust.layout),
        `${preset.id}: invalid exhaust layout`,
      );
      check(
        preset.driveBoost.gainMps > 0 &&
          preset.driveBoost.durationSeconds > preset.launch.burnoutRampSeconds,
        `${preset.id}: invalid driving boost`,
      );
      check(
        preset.launch.boostedBoostMps > preset.launch.boostMps,
        `${preset.id}: boosted launch must exceed regular launch`,
      );
      check(
        preset.launch.assistDurationSeconds > 0 &&
          preset.launch.burnoutRampSeconds > 0 &&
          preset.launch.chargedSpinSeconds > 0 &&
          preset.launch.fireLifetimeSeconds > preset.launch.chargedSpinSeconds,
        `${preset.id}: invalid burnout or fire duration`,
      );
      const entity = () => {
        const vehicle = new VehicleEntity('player', new Simulation());
        vehicle.setPreset(preset);
        return vehicle;
      };
      const stepEntity = (vehicle, controls, seconds) => {
        vehicle.setControls(controls, 'player');
        for (let i = 0; i < Math.ceil(seconds * 120); i++) vehicle.step(1 / 120, null);
      };
      const burn = (shiftSeconds) => {
        const vehicle = entity();
        const sim = vehicle.sim;
        const ramp = preset.launch.burnoutRampSeconds;
        stepEntity(
          vehicle,
          { throttle: 1, steer: 0, action: true },
          Math.max(0, ramp - shiftSeconds),
        );
        stepEntity(vehicle, { throttle: 1, steer: 0, action: true, boost: true }, shiftSeconds);
        const ready = sim.car.boostReady;
        const peakSpin = Math.max(
          ...sim.car.tires.filter((t) => !t.front).map((t) => t.slipSpeedMps),
        );
        const rearTreadSpeed = sim.car.tires
          .filter((t) => !t.front)
          .map((t) => t.wheelSurfaceSpeedMps);
        check(
          rearTreadSpeed.every((speed) => speed > 1 && speed < (shiftSeconds > 0 ? 10 : 7)),
          `${preset.id}: stationary burnout must spin the rear tread`,
        );
        vehicle.setControls(
          { throttle: 1, steer: 0, action: false, boost: shiftSeconds > 0 },
          'player',
        );
        vehicle.step(1 / 120, null);
        const active = sim.car.boostActive;
        const releaseSpeed = magnitude(sim.body.velocity);
        const releaseSpinning = sim.car.tires.filter((t) => !t.front).every((t) => t.spinning);
        stepEntity(
          vehicle,
          { throttle: 1, steer: 0, action: false, boost: shiftSeconds > 0 },
          preset.launch.assistDurationSeconds,
        );
        const result = {
          releaseSpeed,
          releaseSpinning,
          speed: magnitude(sim.body.velocity),
          active,
          ready,
          peakSpin,
        };
        vehicle.dispose();
        return result;
      };
      const regular = burn(0);
      const short = burn(preset.launch.burnoutRampSeconds * 0.5);
      const boosted = burn(preset.launch.burnoutRampSeconds + 1 / 120);
      check(
        boosted.peakSpin > regular.peakSpin * 1.4,
        `${preset.id}: holding Boost did not spin the rear tires faster`,
      );
      check(!regular.ready && !regular.active, `${preset.id}: regular burnout enabled boost`);
      check(!short.ready && short.active, `${preset.id}: partial Shift hold armed charged launch`);
      check(
        boosted.ready && boosted.active,
        `${preset.id}: full Shift hold did not activate boost`,
      );
      check(
        boosted.speed > short.speed + 0.2,
        `${preset.id}: full charge did not improve the launch over a partial charge`,
      );
      check(
        boosted.releaseSpeed < 0.2 && boosted.releaseSpeed >= regular.releaseSpeed,
        `${preset.id}: boosted launch still jumps in one frame`,
      );
      check(
        boosted.speed > regular.speed + 0.35 && boosted.speed < regular.speed + 5,
        `${preset.id}: boosted launch did not beat regular launch`,
      );
      check(
        boosted.releaseSpinning && boosted.peakSpin >= 5.1,
        `${preset.id}: boosted launch has no maximum-speed rear tire spin`,
      );
      const releasedShift = entity();
      stepEntity(
        releasedShift,
        { throttle: 1, steer: 0, action: true, boost: true },
        preset.launch.burnoutRampSeconds + 0.1,
      );
      stepEntity(releasedShift, { throttle: 1, steer: 0, action: true, boost: false }, 1 / 120);
      stepEntity(releasedShift, { throttle: 1, steer: 0, action: false, boost: false }, 1 / 120);
      check(
        !releasedShift.sim.car.boostActive,
        `${preset.id}: releasing Shift did not cancel the charged launch`,
      );
      releasedShift.dispose();
      const cruising = entity(),
        boostedDrive = entity();
      for (const vehicle of [cruising, boostedDrive])
        stepEntity(vehicle, { throttle: 1, steer: 0, action: false }, 1);
      check(!cruising.sim.car.boostActive, `${preset.id}: ordinary throttle enabled boost`);
      const drive = { throttle: 1, steer: 0, action: false, boost: true };
      stepEntity(boostedDrive, drive, 1 / 120);
      check(
        boostedDrive.sim.car.boostActive &&
          boostedDrive.sim.car.statusEffects
            .indicators()
            .some((effect) => effect.label === 'Boost'),
        `${preset.id}: held boost did not activate its status`,
      );
      const remaining = preset.driveBoost.durationSeconds + 0.1;
      stepEntity(boostedDrive, drive, remaining);
      stepEntity(cruising, { throttle: 1, steer: 0, action: false }, remaining + 1 / 120);
      const boostGain =
        magnitude(boostedDrive.sim.body.velocity) - magnitude(cruising.sim.body.velocity);
      check(
        boostGain > preset.driveBoost.gainMps * 0.5 && boostGain < preset.driveBoost.gainMps * 2.6,
        `${preset.id}: driving boost speed gain ${boostGain.toFixed(2)} m/s is out of range`,
      );
      check(
        !boostedDrive.sim.car.boostActive,
        `${preset.id}: held boost continued beyond its recorded burst`,
      );
      stepEntity(boostedDrive, { ...drive, boost: false }, 1.1);
      check(
        !boostedDrive.sim.car.boostActive,
        `${preset.id}: boost continued after releasing Shift`,
      );
      stepEntity(boostedDrive, drive, 1 / 120);
      check(
        boostedDrive.sim.car.boostActive,
        `${preset.id}: releasing and pressing Shift did not permit another boost`,
      );
      cruising.dispose();
      boostedDrive.dispose();
    }
    const groundFire = new TireFire();
    groundFire.ignite(v(0, 0), v(2, 0), 0.3, 2, 0.1);
    const initialHeat = groundFire.stamps().reduce((sum, stamp) => sum + stamp.strength, 0);
    groundFire.step(0.1);
    check(
      groundFire.stamps().reduce((sum, stamp) => sum + stamp.strength, 0) < initialHeat,
      'ground fire should decay in place instead of gaining heat from a passing car',
    );
    runFor({ tick: (_, dt) => groundFire.step(dt) }, null, 2.1);
    check(groundFire.count === 0, 'fire did not extinguish after its lifetime');
    const field = new TireFire();
    field.ignite(v(100, 100), v(100, 280), 8, 3, 7);
    const snapshot = field.captureState();
    field.step(0.2);
    field.restoreState(snapshot);
    check(field.count === snapshot.points.length, 'ground fire path did not restore');
    check(
      field.stamps().every((stamp) => stamp.stir === false && stamp.point.x === 100),
      'ground fire sources should stay at their document positions in the shared field',
    );
    const engine = ENGINE_PROFILES.flat6;
    const vehicle = gearVehicle(engine, VEHICLE_PRESETS.sports);
    const spinUp = (charged, seconds = 1.1) => {
      const drive = new Drivetrain(engine, vehicle);
      drive.setThrottle(1);
      drive.setBrake(0.85);
      for (let i = 0; i < Math.ceil(seconds * 120); i++) {
        const dt = 1 / 120,
          charge = Math.min(1, (i * dt) / 1.05);
        drive.ww = 0;
        if (charged) {
          const targetRpm = Math.min(
            engine.redlineRpm * 0.55,
            engine.idleRpm + 1500 + 900 * charge,
          );
          drive.burnoutClutchOverride = Math.max(
            0.08,
            Math.min(0.7, 0.4 + (drive.rpm - targetRpm) * 0.0003),
          );
          drive.launchFlareRpm = 2400 + 900 * charge;
        }
        drive.step(dt, i * dt);
      }
      return drive.rpm;
    };
    check(
      spinUp(true) > spinUp(false) + 300 && spinUp(true) < engine.redlineRpm * 0.7,
      'charged clutch and rev ramp did not audibly raise engine RPM',
    );
    check(
      spinUp(true, 2.5) < engine.redlineRpm * 0.6,
      'sustained charged burnout revved near the limiter',
    );
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    throw new Error('Regression assertions failed; see diagnostics above.');
  } else
    console.log('Regular and charged launches, tire spin, and stationary fire fade checks passed.');
});
