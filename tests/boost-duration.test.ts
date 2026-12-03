import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { Simulation } from '../packages/engine/src/vehicle/simulation';
import { boostDurationSeconds } from '../packages/engine/src/vehicle/boost-duration';

const drive = { throttle: 1, steer: 0, action: false, boost: true };
const step = 1 / 120;
function advance(sim: Simulation, seconds: number, controls = drive) {
  for (let i = 0; i < Math.ceil(seconds / step); i++) sim.tick(controls, step);
}

test('boost duration follows the prepared recording and a held press cannot repeat it', () => {
  const manifest = JSON.parse(
    readFileSync(
      new URL('../packages/engine/src/assets/audio/default/processing.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(boostDurationSeconds, manifest.boost.output.durationSeconds);
  const sim = new Simulation();
  sim.tick(drive, step);
  assert.equal(sim.car.boostActive, true);
  advance(sim, boostDurationSeconds);
  assert.equal(sim.car.boostActive, false, 'the burst ends at the recording duration');
  advance(sim, boostDurationSeconds);
  assert.equal(sim.car.boostActive, false, 'holding cannot start another burst');
  sim.tick({ ...drive, boost: false }, step);
  sim.tick(drive, step);
  assert.equal(sim.car.boostActive, true, 'release and repress starts another burst');
});

test('throttle and brake interruptions consume the press until it is released', () => {
  for (const interruption of [
    { ...drive, throttle: 0 },
    { ...drive, action: true },
  ]) {
    const sim = new Simulation();
    advance(sim, 0.2);
    sim.tick(interruption, step);
    assert.equal(sim.car.boostActive, false);
    sim.tick(drive, step);
    assert.equal(sim.car.boostActive, false, 'resuming throttle cannot replay the same press');
    sim.tick({ ...drive, boost: false }, step);
    sim.tick(drive, step);
    assert.equal(sim.car.boostActive, true);
  }
});

test('checkpoints retain the remaining burst and used press; reset rearms it', () => {
  const sim = new Simulation();
  advance(sim, 0.6);
  const saved = sim.captureState();
  const remaining = sim.car.statusEffects.remaining('boost');
  advance(sim, boostDurationSeconds);
  assert.equal(sim.car.boostActive, false);
  sim.restoreState(saved);
  assert.equal(sim.car.statusEffects.remaining('boost'), remaining);
  advance(sim, remaining + step);
  assert.equal(sim.car.boostActive, false, 'restoring cannot grant a fresh full burst');
  const spent = sim.captureState();
  sim.tick({ ...drive, boost: false }, step);
  sim.restoreState(spent);
  sim.tick(drive, step);
  assert.equal(sim.car.boostActive, false, 'the saved spent press remains latched');
  sim.reset();
  sim.tick(drive, step);
  assert.equal(sim.car.boostActive, true);
});

test('a shorter authored boost duration ends the burst sooner', () => {
  const sim = new Simulation();
  const preset = structuredClone(sim.car.preset);
  preset.driveBoost.durationSeconds = 0.3;
  sim.setPreset(preset);
  sim.tick(drive, step);
  assert.equal(sim.car.boostActive, true);
  advance(sim, 0.3);
  assert.equal(sim.car.boostActive, false);
});
