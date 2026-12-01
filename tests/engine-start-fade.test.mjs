import assert from 'node:assert/strict';
import { test } from 'vitest';

function parameter() {
  const calls = [];
  return {
    value: 0,
    calls,
    cancelScheduledValues(at) {
      calls.push(['cancel', at]);
    },
    setValueAtTime(value, at) {
      this.value = value;
      calls.push(['set', value, at]);
    },
    linearRampToValueAtTime(value, at) {
      calls.push(['ramp', value, at]);
    },
    setTargetAtTime(value, at, constant) {
      calls.push(['target', value, at, constant]);
    },
  };
}

test('procedural combustion engine starts with a 300 ms volume ramp', async () => {
  const { EngineSim } = await import('../packages/engine/src/vendor/engine-sim/engine-sim.js');
  const gain = parameter();
  const engine = {
    running: false,
    ctx: { state: 'running', currentTime: 2 },
    opts: { wavetables: {} },
    _needsRebuild: false,
    _volume: 0.3,
    master: { gain },
    oscs: [],
    _modules: () => [],
    physics: { step: () => ({}) },
    _writeParams: () => {},
  };
  await EngineSim.prototype.start.call(engine);
  assert.deepEqual(gain.calls.at(-1), ['ramp', 0.3, 2.3]);

  gain.calls.length = 0;
  EngineSim.prototype.setVolume.call(engine, 0.4, 0.3);
  assert.deepEqual(gain.calls.at(-1), ['ramp', 0.4, 2.3]);
  gain.calls.length = 0;
  EngineSim.prototype.setVolume.call(engine, 0);
  assert.deepEqual(gain.calls.at(-1), ['target', 0, 2, 0.05]);
});

test('synthetic electric voice fades in and cancels its fade when silenced', async () => {
  const [{ ElectricVehicleAudio }, { vehiclePresets }] = await Promise.all([
    import('../packages/engine/src/audio/electric-audio.ts'),
    import('../packages/engine/src/vehicle/presets.ts'),
  ]);
  const gain = parameter();
  const neutral = () => ({ setTargetAtTime() {} });
  const electric = Object.assign(Object.create(ElectricVehicleAudio.prototype), {
    context: { currentTime: 2 },
    range: vehiclePresets.electricGt.sound.electric,
    output: { gain },
    warning: { gain: neutral() },
    motor: { gain: neutral() },
    motorFundamental: { frequency: neutral() },
    motorHarmonic: { frequency: neutral() },
    airFilter: { frequency: neutral() },
    voices: [],
    disposed: false,
    enabled: false,
  });
  electric.update(0, 0, true);
  assert.deepEqual(gain.calls.at(-1), ['ramp', 1, 2.3]);
  electric.silence();
  assert.deepEqual(gain.calls.at(-3), ['cancel', 2]);
  assert.deepEqual(gain.calls.at(-1), ['target', 0, 2, 0.045]);
});

test('unmuting a running vehicle fades the shared output over 300 ms', async () => {
  const { EngineAudio } = await import('../packages/engine/src/audio/engine-audio.ts');
  const gain = parameter();
  const audio = Object.assign(Object.create(EngineAudio.prototype), {
    output: { gain, context: { currentTime: 2 } },
    masterVolume: 0.4,
    proximity: 1,
    appliedVolume: 0,
  });
  audio.syncOutputVolume();
  assert.deepEqual(gain.calls.at(-1), ['ramp', 0.4, 2.3]);
});
