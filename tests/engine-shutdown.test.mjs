import { test } from 'vitest';
import assert from 'node:assert/strict';
test('synthetic engine shutdown remains audible without starter samples', async () => {
  {
    const [{ EngineShutdownAudio }, { vehiclePresets }] = await Promise.all([
      import('../packages/engine/src/audio/engine-shutdown.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const played = [];
    const param = () => ({
      value: 0,
      setValueAtTime(value) {
        this.value = value;
      },
      linearRampToValueAtTime(value) {
        this.value = value;
      },
      exponentialRampToValueAtTime(value) {
        this.value = value;
      },
    });
    const node = () => ({
      gain: param(),
      frequency: param(),
      Q: param(),
      connect(next) {
        return next;
      },
      disconnect() {},
      addEventListener() {},
      start() {
        played.push(this);
      },
      stop() {},
    });
    const context = {
      currentTime: 10,
      sampleRate: 48000,
      destination: node(),
      createGain: node,
      createOscillator: node,
      createBiquadFilter: node,
      createBufferSource: node,
      createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
    };
    const shutdown = new EngineShutdownAudio(context);
    assert.equal(played.length, 0, 'constructing the audio graph plays no starter');
    assert.ok(shutdown.stop(vehiclePresets.porsche911997) > 0, 'shutdown remains audible');
    assert.ok(played.length > 0, 'wind-down uses live oscillators and noise');
    shutdown.dispose();
    assert.equal(shutdown.stop(vehiclePresets.porsche911997), 0);
  }
});
