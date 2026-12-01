import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { BoostAudio } from '../packages/engine/src/audio/boost-audio.ts';
import { soundBank } from '../packages/engine/src/audio/sound-bank.ts';
import { installAudioFetch } from './helpers/audio-fetch.mjs';

beforeEach(installAudioFetch);

function context() {
  const sources = [];
  const node = () => ({
    connect(target) {
      return target;
    },
    disconnect() {},
  });
  const param = () => ({
    value: 0,
    setValueAtTime(value) {
      this.value = value;
    },
    setTargetAtTime(value) {
      this.value = value;
    },
    cancelScheduledValues() {},
  });
  return {
    sources,
    currentTime: 0,
    destination: node(),
    async decodeAudioData(bytes) {
      return { duration: 2, bytes: bytes.byteLength };
    },
    createGain: () => ({ ...node(), gain: param() }),
    createBufferSource() {
      const source = {
        ...node(),
        playbackRate: { value: 1 },
        stopped: false,
        start() {},
        stop() {
          this.stopped = true;
          this.onended?.();
        },
      };
      sources.push(source);
      return source;
    },
  };
}

test('boost loads a file, plays its intro once and releases each held voice', async () => {
  const audio = context();
  const boost = new BoostAudio(audio);
  boost.setBoosting(true);
  await soundBank(audio).load('boost');
  assert.equal(audio.sources.length, 1);
  assert.equal(audio.sources[0].loopStart, 0.75);
  assert.equal(audio.sources[0].loop, true);
  boost.setBoosting(false);
  assert.equal(audio.sources[0].stopped, true);
  boost.setBoosting(true);
  assert.equal(audio.sources.length, 2);
  boost.dispose();
  assert.equal(audio.sources[1].stopped, true);
});
