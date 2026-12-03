import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { installAudioFetch } from './helpers/audio-fetch.mjs';

beforeEach(installAudioFetch);
test('rocket audio regressions', async () => {
  {
    const { RocketAudio } = await import('../packages/engine/src/audio/rocket-audio.ts');
    const played = [];
    const sources = [];
    let decoded = 0;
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
      createBufferSource() {
        const source = node();
        sources.push(source);
        return source;
      },
      createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
      async decodeAudioData(bytes) {
        decoded++;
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
    assert.equal(played.length, 3, 'rocket flight starts synthesized noise');
    assert.equal(decoded, 1, 'launch and blast decode the shared explosion just once');
    assert.equal(sources[0].buffer, sources[1].buffer);
    assert.equal(
      sources[0].playbackRate.value,
      2 ** (7 / 12),
      'launch is transposed up seven semitones',
    );
    assert.equal(sources[1].playbackRate.value, 1, 'the blast keeps its original pitch');
    assert.equal(sources[2].loop, true);
    audio.setFlightProximity(0);
    audio.setMasterVolume(0.25);
    audio.dispose();
    console.log('Shared rocket recording, pitch-shifted launch, and synthesized flight passed.');
  }
});
