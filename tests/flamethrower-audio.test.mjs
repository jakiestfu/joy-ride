import { test } from 'vitest';
import assert from 'node:assert/strict';
import { FlamethrowerAudio } from '../packages/engine/src/audio/flamethrower-audio.ts';
import { NoiseLoop } from '../packages/engine/src/audio/noise-audio.ts';

function context() {
  const sources = [];
  let buffers = 0;
  const param = () => ({
    value: 0,
    targets: [],
    setTargetAtTime(value, at, seconds) {
      this.value = value;
      this.targets.push({ value, at, seconds });
    },
  });
  const node = () => ({
    connect(next) {
      return next;
    },
    disconnect() {
      this.disconnected = true;
    },
  });
  return {
    sources,
    get buffers() {
      return buffers;
    },
    currentTime: 0,
    sampleRate: 8000,
    destination: node(),
    createBuffer(_channels, length) {
      buffers++;
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param() }),
    createBufferSource() {
      const source = {
        ...node(),
        playbackRate: { value: 1 },
        stoppedAt: [],
        start() {},
        stop(at) {
          this.stoppedAt.push(at);
        },
      };
      sources.push(source);
      return source;
    },
  };
}

test('flame and ghost synthesize shared noise without fetching or decoding files', () => {
  const audio = context();
  const flame = new FlamethrowerAudio(audio);
  const ghost = new NoiseLoop(audio, audio.destination, 'ghost', 0.1);
  assert.equal(audio.sources.length, 0, 'idle effects do not run sources');
  flame.setPressed(true);
  flame.setPressed(true);
  ghost.setLevel(1);
  assert.equal(audio.sources.length, 2, 'held effects do not retrigger');
  assert.equal(audio.buffers, 1, 'flame and ghost share one generated buffer');
  assert.equal(audio.sources[0].buffer, audio.sources[1].buffer);
  const data = audio.sources[0].buffer.getChannelData(0);
  assert.ok(data.some((value) => Math.abs(value) > 0.01));
  assert.ok(data.every(Number.isFinite));
  assert.ok(
    Math.abs(data[0] - data[data.length - 1]) < 1e-6,
    'noise wraps without a boundary jump',
  );
  assert.ok(audio.sources.every((source) => source.loop));
  flame.setPressed(false);
  assert.equal(audio.sources[0].stoppedAt[0], 0.18, 'release lets the noise fade before stopping');
  flame.setPressed(true);
  audio.sources[0].onended();
  flame.setPressed(true);
  assert.equal(audio.sources.length, 3, 'an old release cannot clear a new voice');
  ghost.silence();
  flame.dispose();
  ghost.dispose();
  assert.ok(audio.sources.every((source) => source.stoppedAt.length));
  flame.setPressed(true);
  ghost.setLevel(1);
  assert.equal(audio.sources.length, 3, 'disposed effects stay silent');
});
