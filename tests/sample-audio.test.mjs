import { test, vi } from 'vitest';
import { installAudioFetch } from './helpers/audio-fetch.mjs';
import assert from 'node:assert/strict';
test('sample audio regressions', async () => {
  {
    const [
      { SampleLoop, SampleShot },
      { default: fireUrl },
      { default: crushUrl },
      { default: explosionUrl },
    ] = await Promise.all([
      import('../packages/engine/src/audio/sample-audio.ts'),
      import('../packages/engine/src/assets/audio/cleared/fire.opus?inline'),
      import('../packages/engine/src/assets/audio/cleared/crush.opus?inline'),
      import('../packages/engine/src/assets/audio/cleared/explosion.opus?inline'),
    ]);
    const sources = [];
    const param = () => ({
      value: 0,
      ramps: [],
      setTargetAtTime(value, time, seconds) {
        this.value = value;
        this.ramps.push({ value, time, seconds });
      },
      cancelScheduledValues() {},
      setValueAtTime(value) {
        this.value = value;
      },
      linearRampToValueAtTime(value, time) {
        this.value = value;
        this.ramps.push({ value, time });
      },
    });
    const node = () => ({
      gain: param(),
      playbackRate: param(),
      connect(next) {
        return next;
      },
      disconnect() {},
      start() {},
      stop() {
        this.onended?.();
      },
    });
    const context = {
      currentTime: 0,
      destination: node(),
      createGain: node,
      createBufferSource() {
        const source = node();
        sources.push(source);
        return source;
      },
      async decodeAudioData(bytes) {
        return { duration: bytes.byteLength / 10000 };
      },
    };
    const fire = new SampleLoop(context, context.destination, fireUrl, 0.5, {
      attackSeconds: 0.16,
      releaseSeconds: 0.24,
    });
    const fireGain = fire.gain.gain;
    const crush = new SampleShot(context, context.destination, crushUrl);
    await Promise.all([fire.loadComplete, crush.loadComplete]);
    fire.setLevel(0.7);
    fire.setLevel(0.3);
    fire.silence();
    assert.deepEqual(
      fireGain.ramps.map((ramp) => ramp.seconds),
      [0.16, 0.24, 0.24],
      'burning audio should fade in and out with separate envelopes',
    );
    fire.setLevel(0.8);
    assert.equal(sources.length, 1, 'all burning objects must share one loop source');
    assert.equal(sources[0].loop, true);
    crush.play();
    assert.equal(sources.length, 2, 'crush contact should make one recorded shot');
    let resolveExplosion;
    const delayedContext = {
      ...context,
      decodeAudioData: () =>
        new Promise((resolve) => {
          resolveExplosion = resolve;
        }),
    };
    const explosion = new SampleShot(delayedContext, context.destination, explosionUrl, 0.58, {
      queueWhileLoading: true,
    });
    explosion.play(0.8);
    assert.equal(sources.length, 2, 'an explosion waits for its sample to decode');
    await new Promise((resolve) => setImmediate(resolve));
    resolveExplosion({ duration: 2.8 });
    await explosion.loadComplete;
    assert.equal(sources.length, 3, 'the pending explosion plays when decoding finishes');
    explosion.dispose();
    const synchronized = new SampleLoop(context, context.destination, fireUrl, 0.5, {
      followLevel: true,
    });
    await synchronized.loadComplete;
    for (const level of [0.8, 0.4, 0.001, 0]) {
      synchronized.setLevel(level);
      const ramp = synchronized.gain.gain.ramps.at(-1);
      assert.equal(ramp.value, level * 0.5, 'follow the caller envelope all the way to silence');
      assert.ok(
        ramp.time - context.currentTime <= 1 / 120 + 1e-9,
        'no independent audio fade tail',
      );
      context.currentTime += 1 / 60;
    }
    synchronized.dispose();
    fire.dispose();
    crush.dispose();
    console.log('Shared fire loop, crush cue, and queued explosion passed.');
  }
});

test('bullet impacts reuse one sample with pitch variation and retain impact limits', async () => {
  installAudioFetch();
  const [{ EngineAudio }, { SampleShot }] = await Promise.all([
    import('../packages/engine/src/audio/engine-audio.ts'),
    import('../packages/engine/src/audio/sample-audio.ts'),
  ]);
  const voices = [];
  const node = () => ({
    gain: { value: 0 },
    playbackRate: { value: 1 },
    connect(next) {
      return next;
    },
    disconnect() {},
    start() {},
    stop() {
      this.onended?.();
    },
  });
  const context = {
    currentTime: 0,
    createGain: node,
    createBufferSource() {
      const source = node();
      voices.push(source);
      return source;
    },
    async decodeAudioData() {
      return { duration: 0.38 };
    },
  };
  const ricochet = new SampleShot(context, node(), 'ricochet');
  await ricochet.loadComplete;
  const audio = Object.assign(Object.create(EngineAudio.prototype), {
    active: true,
    stopping: false,
    disposed: false,
    engine: { ctx: context },
    ricochet,
    lastRicochetAt: -Infinity,
  });
  const random = vi
    .spyOn(Math, 'random')
    .mockReturnValueOnce(0)
    .mockReturnValueOnce(0)
    .mockReturnValueOnce(0)
    .mockReturnValueOnce(1);
  audio.playBulletImpact(1);
  audio.playBulletImpact(1);
  assert.equal(voices.length, 1, 'rapid impacts are still rate limited');
  context.currentTime = 0.1;
  audio.playBulletImpact(0.5);
  assert.equal(voices.length, 2);
  assert.equal(voices[0].buffer, voices[1].buffer, 'both impacts use the same decoded slice');
  assert.ok(voices[0].playbackRate.value < 1);
  assert.ok(voices[1].playbackRate.value > 1);
  assert.ok(Math.abs(voices[0].playbackRate.value - 2 ** (-2 / 12)) < 1e-9);
  assert.ok(Math.abs(voices[1].playbackRate.value - 2 ** (2 / 12)) < 1e-9);
  context.currentTime = 0.2;
  random.mockReturnValue(1);
  audio.playBulletImpact();
  assert.equal(voices.length, 2, 'the impact probability still applies');
  random.mockReturnValue(0);
  audio.active = false;
  audio.playBulletImpact();
  assert.equal(voices.length, 2, 'inactive audio stays silent');
  ricochet.dispose();
});
