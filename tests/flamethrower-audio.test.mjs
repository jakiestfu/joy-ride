import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { FlamethrowerAudio } from '../packages/engine/src/audio/flamethrower-audio.ts';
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

test('flamethrower plays a file while held and releases the voice', async () => {
  const audio = context();
  const flame = new FlamethrowerAudio(audio);
  flame.setPressed(true);
  await soundBank(audio).load('flamethrower');
  assert.equal(audio.sources.length, 1);
  assert.equal(audio.sources[0].loop, true);
  flame.setPressed(false);
  assert.equal(audio.sources[0].stopped, true);
  flame.setPressed(true);
  assert.equal(audio.sources.length, 2);
  flame.dispose();
  assert.equal(audio.sources[1].stopped, true);
});
