import { test } from 'vitest';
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
      import('../packages/engine/src/assets/audio/default/burning-fire.mp3?inline'),
      import('../packages/engine/src/assets/audio/default/crush.mp3?inline'),
      import('../packages/engine/src/assets/audio/default/collision-hard.mp3?inline'),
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
