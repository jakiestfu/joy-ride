import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('game core regressions', async () => {
  {
    const [{ GameLoop }, { GameEvents, snapshotGameEvent }] = await Promise.all([
      import('../packages/engine/src/game/game-loop.ts'),
      import('../packages/engine/src/game/game-events.ts'),
    ]);
    let active = true;
    let steps = 0;
    const frames = [];
    const loop = new GameLoop(
      () => active,
      () => {
        steps++;
      },
      (time, elapsed) => frames.push({ time, elapsed }),
    );
    loop.advance(0);
    loop.advance(1000 / 60);
    assert.equal(steps, 2, 'one 60 Hz frame advances two 120 Hz physics steps');
    assert.equal(frames.length, 2, 'each frame renders once');
    loop.advance(2000);
    assert.ok(steps <= 14, 'a long frame cannot exceed the catch-up limit');
    const beforePause = steps;
    active = false;
    loop.advance(2016);
    active = true;
    loop.advance(2032);
    assert.ok(steps - beforePause <= 2, 'resuming does not replay paused time');
    loop.reset();
    loop.advance(5000);
    assert.ok(steps - beforePause <= 2, 'a reset drops elapsed time');
    const events = new GameEvents();
    const delivered = [];
    events.emit({ kind: 'impact', impact: { speedMps: 6 } });
    events.emit({ kind: 'combustionExplosion', point: { x: 1, y: 2 } });
    events.drain((event) => {
      delivered.push(event.kind);
      if (event.kind === 'impact') events.emit({ kind: 'crush', element: {} });
    });
    assert.deepEqual(
      delivered,
      ['impact', 'combustionExplosion'],
      'events preserve collision order within a step',
    );
    events.drain((event) => delivered.push(event.kind));
    assert.deepEqual(
      delivered,
      ['impact', 'combustionExplosion', 'crush'],
      'events emitted during a drain remain for the next drain',
    );
    const observerErrors = [];
    const isolated = new GameEvents((error) => observerErrors.push(error));
    let consumed = 0;
    let healthyObserver = 0;
    isolated.subscribe(() => {
      throw new Error('Host observer failed');
    });
    isolated.subscribe(() => healthyObserver++);
    isolated.emit({ kind: 'crush', point: { x: 0, y: 0 }, points: 1 });
    isolated.drain(() => consumed++);
    isolated.drain(() => consumed++);
    assert.equal(consumed, 1, 'an observer failure cannot replay already-consumed score');
    assert.equal(healthyObserver, 1, 'one failed observer does not suppress another');
    assert.equal(observerErrors.length, 1, 'observer failure has an explicit reporting boundary');
    assert.equal(
      isolated.captureState().length,
      0,
      'failed delivery never leaves the event pending',
    );
    const previousCanvas = globalThis.HTMLCanvasElement;
    const previousDocument = globalThis.document;
    class HostCanvas {}
    vi.stubGlobal('HTMLCanvasElement', HostCanvas);
    vi.stubGlobal('document', {
      createElement() {
        assert.fail('event snapshots cannot allocate a canvas copy');
      },
    });
    try {
      const canvas = new HostCanvas();
      const impact = {
        kind: 'impact',
        element: canvas,
        impact: { element: canvas, point: { x: 2, y: 3 }, speedMps: 5 },
      };
      const snapshot = snapshotGameEvent(impact);
      assert.equal(snapshot.element, canvas, 'event targets retain host identity');
      assert.equal(snapshot.impact.element, canvas, 'impact targets retain host identity');
      impact.impact.point.x = 100;
      assert.equal(
        snapshot.impact.point.x,
        2,
        'simulation values are copied independently of target identity',
      );
      const pending = new GameEvents();
      pending.emit({ kind: 'object', type: 'hit', element: canvas, point: { x: 4, y: 5 } });
      const saved = pending.captureState();
      pending.clear();
      pending.restoreState(saved);
      pending.drain((event) =>
        assert.equal(event.element, canvas, 'checkpoints preserve canvas target identity'),
      );
    } finally {
      if (previousCanvas) vi.stubGlobal('HTMLCanvasElement', previousCanvas);
      else delete globalThis.HTMLCanvasElement;
      if (previousDocument) vi.stubGlobal('document', previousDocument);
      else delete globalThis.document;
    }
    const nested = new GameEvents();
    const batches = [];
    nested.subscribe((event) => {
      if (event.kind === 'impact') {
        nested.emit({ kind: 'crush', point: { x: 0, y: 0 }, points: 1 });
        nested.drain(() => assert.fail('reentrant drain must not consume the next batch'));
      }
    });
    nested.emit({ kind: 'impact', impact: { speedMps: 1 } });
    nested.drain((event) => batches.push(event.kind));
    assert.deepEqual(batches, ['impact']);
    nested.drain((event) => batches.push(event.kind));
    assert.deepEqual(batches, ['impact', 'crush'], 'nested emissions remain a later batch');
    const fatal = new GameEvents();
    fatal.emit({ kind: 'crush', point: { x: 0, y: 0 }, points: 1 });
    assert.throws(() =>
      fatal.drain(() => {
        throw new Error('Internal consumer failed');
      }),
    );
    fatal.drain(() => assert.fail('fatal internal consumption must not replay the event'));
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancelRaf = globalThis.cancelAnimationFrame;
    const scheduled = new Map();
    let nextFrame = 0;
    vi.stubGlobal('requestAnimationFrame', (callback) => {
      const id = ++nextFrame;
      scheduled.set(id, callback);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id) => scheduled.delete(id));
    try {
      let broken = true;
      const failures = [];
      const scheduler = new GameLoop(
        () => true,
        () => {},
        () => {
          if (broken) throw new Error('Internal render failed');
        },
        undefined,
        undefined,
        (error) => failures.push(error),
      );
      const frame = (time) => {
        const [id, callback] = scheduled.entries().next().value;
        scheduled.delete(id);
        callback(time);
      };
      scheduler.start();
      frame(0);
      assert.equal(scheduler.status, 'failed', 'fatal faults leave an explicit failed state');
      assert.equal(scheduled.size, 0, 'fatal faults cancel automatic frame scheduling');
      assert.equal(failures.length, 1);
      assert.equal(scheduler.error, failures[0]);
      broken = false;
      scheduler.start();
      frame(16);
      assert.equal(scheduler.status, 'running', 'explicit restart can recover after fault repair');
      assert.equal(scheduled.size, 1, 'restart cannot leave a wedged running flag');
      scheduler.stop();
      assert.equal(scheduled.size, 0);
    } finally {
      if (originalRaf) vi.stubGlobal('requestAnimationFrame', originalRaf);
      else delete globalThis.requestAnimationFrame;
      if (originalCancelRaf) vi.stubGlobal('cancelAnimationFrame', originalCancelRaf);
      else delete globalThis.cancelAnimationFrame;
    }
    console.log('Fixed-step clock, pause/drop policy, render cadence, and event order passed.');
  }
});
