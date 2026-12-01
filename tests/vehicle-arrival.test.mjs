import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Simulation, magnitude, v } from '../packages/engine/src/vehicle/simulation.ts';
import { vehiclePresets } from '../packages/engine/src/vehicle/presets.ts';
import {
  planVehicleArrival,
  VehicleArrival,
} from '../packages/browser/src/vehicle/vehicle-arrival.ts';

test('arrival is already handbraking on its first frame and stops near the target', () => {
  const scale = 28;
  for (const [preset, skidDistance, steer, initialSpeedMps] of [
    [vehiclePresets.porsche911997, 185, 0.04],
    [vehiclePresets.porsche911997, 440, -0.16, 34],
    [vehiclePresets.jeepWrangler, 185, 0.04],
    [vehiclePresets.jeepWrangler, 440, -0.16, 34],
  ]) {
    const sim = new Simulation();
    sim.setPreset(preset);
    const plan = planVehicleArrival(
      {
        target: { xPx: 500, yPx: 0 },
        approach: { angleRad: 0, distancePx: skidDistance, initialSpeedMps, fadeFraction: 0.5 },
        handbrake: { steer },
      },
      sim,
      scale,
    );
    assert.ok(plan);
    assert.ok(magnitude(plan.velocity) > 10, 'the car enters at speed');
    if (initialSpeedMps) assert.ok(plan.serviceBrake > 0, 'short, fast skids add service braking');
    sim.body.position = v(plan.start.x / scale, -plan.start.y / scale);
    sim.body.angle = plan.headingRad;
    sim.body.velocity = plan.velocity;
    const arrival = new VehicleArrival(plan.fadeDurationSeconds, plan.steer, plan.serviceBrake);
    assert.equal(arrival.opacity, 0);
    let frames = 0;
    let firstInput;
    let fullOpacityFrame = null;
    while (!arrival.complete && frames++ < 420) {
      const position = v(sim.body.position.x * scale, -sim.body.position.y * scale);
      const input = arrival.drive(sim, position, scale, 1 / 60);
      if (arrival.opacity === 1 && fullOpacityFrame === null) fullOpacityFrame = frames;
      firstInput ??= input;
      if (frames === 1) assert.ok(arrival.opacity < 0.1, 'the moving car fades in gradually');
      if (!arrival.complete)
        assert.equal(input.action, true, 'the entire moving entrance is a skid');
      sim.tick(input, 1 / 60, null);
    }
    assert.deepEqual(
      { action: firstInput.action, throttle: firstInput.throttle },
      { action: true, throttle: 0 },
    );
    if (initialSpeedMps) assert.ok(firstInput.brake > 0);
    assert.ok(arrival.complete, 'the arrival completes');
    const end = v(sim.body.position.x * scale, -sim.body.position.y * scale);
    const error = magnitude(v(end.x - plan.destination.x, end.y - plan.destination.y));
    assert.ok(
      error < 160,
      `${preset.id} skid ${skidDistance}px stopped ${Math.round(error)}px away`,
    );
    assert.ok(magnitude(sim.body.velocity) < 0.5, 'the car stopped');
    assert.equal(arrival.opacity, 1);
    assert.ok(
      fullOpacityFrame / frames > 0.35 && fullOpacityFrame / frames < 0.65,
      `fade completed after ${fullOpacityFrame}/${frames} frames`,
    );
  }
});
