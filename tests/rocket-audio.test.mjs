import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { soundBank } from '../packages/engine/src/audio/sound-bank.ts';
import { installAudioFetch } from './helpers/audio-fetch.mjs';

beforeEach(installAudioFetch);
test('rocket audio regressions', async () => {
  {
    const { RocketAudio } = await import('../packages/engine/src/audio/rocket-audio.ts');
    const played = [];
    const param = () => ({
      value: 0,
      setValueAtTime(value) {
        this.value = value;
      },
      setTargetAtTime(value) {
        this.value = value;
      },
      exponentialRampToValueAtTime(value) {
        this.value = value;
      },
      cancelScheduledValues() {},
    });
    const node = () => ({
      gain: param(),
      frequency: param(),
      playbackRate: param(),
      Q: param(),
      connect(next) {
        return next;
      },
      disconnect() {},
      addEventListener(_name, callback) {
        this.ended = callback;
      },
      start() {
        played.push(this.buffer?.duration ?? 0);
      },
      stop() {
        this.ended?.();
      },
    });
    const context = {
      currentTime: 0,
      sampleRate: 8000,
      destination: node(),
      createGain: node,
      createBiquadFilter: node,
      createBufferSource: node,
      createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
      async decodeAudioData(bytes) {
        return { duration: bytes.byteLength / 10000 };
      },
    };
    const audio = new RocketAudio(context, 0.5);
    await audio.ready;
    audio.playLaunch(0);
    assert.equal(played.length, 0, 'inaudible launch must not create a voice');
    audio.playLaunch(1);
    audio.playExplosion(0.5);
    assert.equal(played.length, 2, 'launch and blast must each play a decoded file');
    audio.setFlightProximity(0.5);
    await soundBank(context).load('flamethrower');
    assert.equal(played.length, 3, 'rocket flight uses the flamethrower roar');
    audio.setFlightProximity(0);
    audio.setMasterVolume(0.25);
    audio.dispose();
    console.log('File-backed rocket launch, explosion, and proximity flight roar passed.');
  }
});
