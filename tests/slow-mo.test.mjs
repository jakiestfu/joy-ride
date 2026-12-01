import { test } from 'vitest';
import assert from 'node:assert/strict';
test('slow mo regressions', async () => {
  {
    const [{ SlowMo }, { GameLoop }, { setAudioTimeScale, timeScaled, disposeAudioTimeScale }] =
      await Promise.all([
        import('../packages/engine/src/game/slow-mo.ts'),
        import('../packages/engine/src/game/game-loop.ts'),
        import('../packages/engine/src/audio/time-scale.ts'),
      ]);
    const defaults = new SlowMo();
    defaults.start();
    defaults.advance(1);
    assert.equal(defaults.options.zoomFactor, 0, 'default opts out of camera zoom');
    assert.equal(defaults.zoomFactor, 1, 'disabled zoom leaves actual camera scale unchanged');
    const close = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-9, `${message}: ${a} vs ${b}`);
    for (const hz of [30, 60, 120, 144]) {
      const slow = new SlowMo({ zoomFactor: 1.1 });
      slow.start();
      let simulated = 0;
      for (let frame = 0; frame < hz; frame++) simulated += slow.advance(1 / hz);
      close(slow.speedFactor, 0.5, 'settled speed');
      close(slow.zoomFactor, 1.1, 'settled zoom');
      close(simulated, 0.575, `exact integrated ramp at ${hz}Hz`);
      slow.stop();
      for (let frame = 0; frame < hz; frame++) slow.advance(1 / hz);
      close(slow.speedFactor, 1, 'exit speed');
      close(slow.zoomFactor, 1, 'exit zoom');
    }
    const slow = new SlowMo({ curve: 'linear', zoomFactor: 1.1 });
    slow.start();
    close(slow.advance(0.15), 0.13125, 'linear half ramp area');
    close(slow.speedFactor, 0.75, 'speed midpoint');
    close(slow.zoomFactor, 1.05, 'zoom midpoint');
    const saved = slow.captureState();
    slow.stop();
    close(slow.speedFactor, 0.75, 'reversal has no discontinuity');
    slow.advance(0.15);
    close(slow.speedFactor, 0.875, 'reverses from present speed');
    slow.restoreState(saved);
    slow.advance(0.15);
    close(slow.speedFactor, 0.5, 'checkpoint resumes ramp');
    slow.configure({ speedFactor: 0.25, zoomFactor: 1.3 });
    close(slow.speedFactor, 0.5, 'live configure does not jump');
    slow.advance(0.3);
    close(slow.speedFactor, 0.25, 'live configure reaches new speed');
    slow.reset();
    close(slow.speedFactor, 1, 'reset');
    assert.equal(slow.active, false);
    slow.configure({ rampMs: 0 });
    slow.start();
    close(slow.speedFactor, 0.25, 'zero ramp is instant');
    slow.stop();
    close(slow.zoomFactor, 1, 'zero ramp exits instantly');
    for (const options of [
      { speedFactor: 0 },
      { speedFactor: 2 },
      { speedFactor: NaN },
      { rampMs: -1 },
      { rampMs: Infinity },
      { zoomFactor: -0.1 },
      { curve: 'oops' },
    ])
      assert.throws(() => slow.configure(options));
    assert.throws(() => slow.advance(-1));
    assert.throws(() => slow.advance(NaN));
    let active = true,
      steps = 0,
      frames = 0;
    const fixed = new SlowMo({ speedFactor: 0.5, rampMs: 0 });
    fixed.start();
    const loop = new GameLoop(
      () => active,
      (dt) => {
        close(dt, 0.5 / 120, 'half game time per full-rate physics update');
        steps++;
      },
      () => frames++,
      1 / 120,
      12,
      () => {},
      (dt) => fixed.advance(dt),
    );
    loop.advance(0);
    for (let i = 1; i <= 60; i++) loop.advance((i * 1000) / 60);
    assert.equal(steps, 120, 'half speed retains the full 120 Hz physics cadence');
    assert.equal(frames, 61);
    const previous = steps;
    active = false;
    loop.advance(1100);
    assert.equal(steps, previous);
    active = true;
    loop.advance(1116);
    assert.ok(steps - previous <= 2, 'no paused catchup');
    for (const speedFactor of [1, 0.5, 0.1, 0.01, 0.001]) {
      for (const hz of [30, 60, 120, 144]) {
        const clock = new SlowMo({ speedFactor, rampMs: 0 });
        clock.start();
        let ticks = 0,
          gameTime = 0;
        const frameTicks = [];
        const smooth = new GameLoop(
          () => true,
          (dt) => {
            ticks++;
            gameTime += dt;
          },
          () => {},
          1 / 120,
          12,
          () => {},
          (dt) => clock.advance(dt),
        );
        smooth.advance(0);
        for (let frame = 1; frame <= hz; frame++) {
          const before = ticks;
          smooth.advance((frame * 1000) / hz);
          frameTicks.push(ticks - before);
        }
        assert.equal(ticks, 120, `120 updates/sec at ${speedFactor}× on ${hz}Hz displays`);
        close(gameTime, speedFactor, 'correct game-time progression');
        if (hz <= 120)
          assert.ok(
            frameTicks.every((n) => n > 0),
            'every frame receives fresh physics, even at extreme slow motion',
          );
      }
    }
    // Easing is sampled per real physics tick, independent of presentation frame rate.
    for (const hz of [30, 60, 120, 144]) {
      const clock = new SlowMo();
      clock.start();
      let gameTime = 0;
      const ramped = new GameLoop(
        () => true,
        (dt) => (gameTime += dt),
        () => {},
        1 / 120,
        12,
        () => {},
        (dt) => clock.advance(dt),
      );
      ramped.advance(0);
      for (let frame = 1; frame <= hz; frame++) ramped.advance((frame * 1000) / hz);
      close(gameTime, 0.575, 'integrated ramp remains exact across display rates');
    }
    const stalled = new SlowMo();
    stalled.start();
    const stalledLoop = new GameLoop(
      () => true,
      () => {},
      () => {},
      1 / 120,
      12,
      () => {},
      (dt) => stalled.advance(dt),
    );
    stalledLoop.advance(0);
    stalledLoop.advance(500);
    close(stalled.speedFactor, 0.5, 'a dropped frame does not stretch the real-time ramp');
    // Shared detune is additive: source-specific playback rates and pitch automation survive.
    const calls = [],
      targets = new Set();
    const context = {
      currentTime: 10,
      createConstantSource() {
        return {
          offset: {
            value: 0,
            cancelScheduledValues() {},
            setValueAtTime(v) {
              this.value = v;
            },
            linearRampToValueAtTime(v, t) {
              this.value = v;
              calls.push([v, t]);
            },
          },
          start() {},
          stop() {
            calls.push('stop');
          },
          connect(p) {
            targets.add(p);
          },
          disconnect(p) {
            if (p) targets.delete(p);
            else targets.clear();
          },
        };
      },
    };
    const node = () => ({
      context,
      detune: { value: 37 },
      playbackRate: { value: 1.25 },
      addEventListener(_event, callback) {
        this.ended = callback;
      },
    });
    const a = timeScaled(node());
    setAudioTimeScale(context, 0.5);
    assert.equal(calls.at(-1)[0], -1200, 'half-speed is one octave down');
    assert.equal(a.detune.value, 37, 'voice pitch not overwritten');
    assert.equal(a.playbackRate.value, 1.25);
    const b = timeScaled(node());
    assert.equal(targets.size, 2, 'voices started mid-ramp share clock');
    a.ended();
    assert.equal(targets.size, 1, 'finished voices release clock connection');
    setAudioTimeScale(context, 1);
    assert.equal(calls.at(-1)[0], 0, 'normal pitch restored');
    b.ended();
    disposeAudioTimeScale(context);
    assert.equal(targets.size, 0);
    console.log(
      'Slow-mo passed: exact curves at 30/60/120/144Hz, live changes, reversal, checkpoints, pause, fixed physics/render cadence and active/new audio voices.',
    );
  }
});
