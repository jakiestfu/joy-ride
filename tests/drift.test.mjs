import { test } from 'vitest';
test('drift regressions', async () => {
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
  };
  {
    const [{ Simulation, magnitude, v }, { vehiclePresets }] = await Promise.all([
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const make = (preset, speed = 0) => {
      const sim = new Simulation();
      sim.setPreset(preset);
      sim.body.velocity = v(speed, 0);
      return sim;
    };
    const run = (sim, input, seconds) => {
      for (let i = 0; i < Math.round(seconds * 120); i++) sim.tick(input, 1 / 120);
    };
    for (const preset of Object.values(vehiclePresets)) {
      const drift = make(preset, 12);
      run(drift, { throttle: 1, steer: 1, action: true }, 0.75);
      const speed = magnitude(drift.body.velocity);
      check(
        drift.car.fastDrifting &&
          drift.car.drifting &&
          speed >= 11.5 &&
          Math.abs(drift.car.slideAngleRad) > 0.16 &&
          drift.car.tires.filter((tire) => !tire.front).every((tire) => tire.skidding) &&
          !drift.car.boostActive,
        `${preset.id}: fast handbrake drift lost speed, slip, or rear skid marks`,
      );
      const countersteer = make(preset, 12);
      run(countersteer, { throttle: 1, steer: 1, action: true }, 0.75);
      const intoYaw = countersteer.body.spin;
      run(countersteer, { throttle: 1, steer: -1, action: true }, 0.25);
      check(
        countersteer.car.fastDrifting &&
          countersteer.car.countersteering &&
          countersteer.body.spin > 0 &&
          countersteer.body.spin < intoYaw,
        `${preset.id}: countersteering should widen the slide without reversing it`,
      );
      const speedBeforeRelease = magnitude(drift.body.velocity);
      const angleBeforeRelease = drift.body.angle;
      drift.tick({ throttle: 1, steer: 1, action: false }, 1 / 120);
      check(
        !drift.car.fastDrifting &&
          !drift.car.drifting &&
          !drift.car.boostActive &&
          Math.abs(magnitude(drift.body.velocity) - speedBeforeRelease) < 0.5 &&
          Math.abs(drift.body.angle - angleBeforeRelease) < 0.05,
        `${preset.id}: drift release did not return smoothly to ordinary handling`,
      );
      const reverseExit = make(preset, 12);
      run(reverseExit, { throttle: 1, steer: 1, action: true }, 0.35);
      const speedBeforeReverse = magnitude(reverseExit.body.velocity);
      reverseExit.tick({ throttle: -1, steer: 1, action: true }, 1 / 120);
      check(
        !reverseExit.car.fastDrifting &&
          !reverseExit.car.drifting &&
          magnitude(reverseExit.body.velocity) < speedBeforeReverse,
        `${preset.id}: reverse + Space did not hand off to the original handbrake`,
      );
      run(reverseExit, { throttle: -1, steer: 1, action: true }, 0.25);
      check(
        magnitude(reverseExit.body.velocity) < speedBeforeReverse - 1.5,
        `${preset.id}: reverse + Space did not continue braking after a drift`,
      );
      const coastExit = make(preset, 12);
      run(coastExit, { throttle: 1, steer: 1, action: true }, 0.35);
      const speedBeforeCoast = magnitude(coastExit.body.velocity);
      coastExit.tick({ throttle: 0, steer: 1, action: true }, 1 / 120);
      check(
        !coastExit.car.fastDrifting &&
          !coastExit.car.drifting &&
          magnitude(coastExit.body.velocity) < speedBeforeCoast,
        `${preset.id}: releasing throttle while holding Space did not restore the handbrake`,
      );
      const reverseEntry = make(preset, 12);
      reverseEntry.tick({ throttle: -1, steer: 1, action: true }, 1 / 120);
      check(
        !reverseEntry.car.fastDrifting &&
          !reverseEntry.car.drifting &&
          magnitude(reverseEntry.body.velocity) < 12,
        `${preset.id}: reverse + Space entered the drift from forward speed`,
      );
      const coastDrift = make(preset, 12);
      coastDrift.tick({ throttle: 0, steer: 1, action: true }, 1 / 120);
      check(
        !coastDrift.car.fastDrifting &&
          !coastDrift.car.drifting &&
          magnitude(coastDrift.body.velocity) < 12,
        `${preset.id}: Space + steering while coasting bypassed the regular handbrake`,
      );
      const straightBrake = make(preset, 12);
      straightBrake.tick({ throttle: 1, steer: 0, action: true }, 1 / 120);
      check(
        !straightBrake.car.fastDrifting &&
          !straightBrake.car.drifting &&
          magnitude(straightBrake.body.velocity) < 12,
        `${preset.id}: straight Space + throttle bypassed the regular handbrake`,
      );
      const heldShift = make(preset, 12);
      run(heldShift, { throttle: 1, steer: 1, action: true, boost: true }, 0.3);
      check(!heldShift.car.boostActive, `${preset.id}: boost activated during the handbrake drift`);
      heldShift.tick({ throttle: 1, steer: 1, action: false, boost: true }, 1 / 120);
      check(
        !heldShift.car.fastDrifting && heldShift.car.boostActive,
        `${preset.id}: held Shift did not activate when the handbrake was released`,
      );
    }
    const reset = make(vehiclePresets.porsche911997, 12);
    run(reset, { throttle: 1, steer: 1, action: true }, 0.3);
    reset.reset();
    check(
      !reset.car.fastDrifting && !reset.car.drifting && !reset.car.boostActive,
      'reset kept a drift active',
    );
    console.log('Shared drift, countersteering, reverse handbrake, and release checks passed.');
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    throw new Error('Regression assertions failed; see diagnostics above.');
  }
});
