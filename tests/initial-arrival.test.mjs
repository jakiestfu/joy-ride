import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  arrivalTargetPoint,
  defaultInitialArrival,
  followInitialArrivalTarget,
  waitForInitialArrivalDelay,
  waitForInitialArrivalTarget,
} from '../packages/embed/src/startup/initial-arrival.ts';
import {
  entryFromMarker,
  markedInitialArrival,
} from '../packages/browser/src/vehicle/entry-marker.ts';

test('an unmarked embed uses one center-screen entrance with a random approach', () => {
  const viewport = { innerWidth: 800, innerHeight: 600, scrollX: 40, scrollY: 120 };
  assert.deepEqual(
    defaultInitialArrival(viewport, () => 0.25),
    {
      target: { xPx: 440, yPx: 420 },
      approach: { angleRad: Math.PI / 2, distancePx: 185, fadeFraction: 0.5 },
      handbrake: { steer: 0.04 },
    },
  );
  assert.equal(
    defaultInitialArrival({ ...viewport, innerWidth: 320, innerHeight: 320 }, () => 0).approach
      .distancePx,
    128,
  );
});

test('a completed entrance follows marker layout changes until the player interacts', () => {
  let left = 100;
  let top = 80;
  let width = 120;
  let scrollX = 0;
  let scrollY = 0;
  let stopped = false;
  let frameId = 0;
  const frames = new Map();
  const target = {
    isConnected: true,
    getBoundingClientRect: () => ({ left, top, width, height: 60 }),
  };
  const pose = { xPx: 145, yPx: 100, angleRad: 0.6 };
  const parks = [];
  const drive = {
    getPose: () => ({ ...pose }),
    parkAt: (next) => {
      parks.push(next);
      Object.assign(pose, next);
      return true;
    },
  };
  vi.stubGlobal('window', {
    get scrollX() {
      return scrollX;
    },
    get scrollY() {
      return scrollY;
    },
  });
  vi.stubGlobal('requestAnimationFrame', (callback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id) => frames.delete(id));
  const nextFrame = () => {
    const [id, callback] = frames.entries().next().value;
    frames.delete(id);
    callback();
  };
  try {
    const stopAt = { x: 0.25, y: 0.5 };
    const initialPoint = arrivalTargetPoint(target, stopAt);
    const cancel = followInitialArrivalTarget(target, stopAt, initialPoint, drive, () => stopped);
    nextFrame();
    assert.equal(parks.length, 0);

    top += 48;
    width += 40;
    nextFrame();
    assert.deepEqual(parks, [{ xPx: 155, yPx: 148, angleRad: 0.6 }]);

    scrollX = 20;
    scrollY = 30;
    left -= 20;
    top -= 30;
    nextFrame();
    assert.equal(parks.length, 1, 'scrolling does not move the document anchor');

    stopped = true;
    nextFrame();
    assert.equal(frames.size, 0);
    top += 50;
    assert.equal(parks.length, 1);
    cancel();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('the first arrival marker supplies defaults and optional skid values', () => {
  const attributes = new Map([
    ['data-jr-entry-angle-rad', '2.24'],
    ['data-jr-entry-distance-px', '160'],
    ['data-jr-entry-fade-fraction', '0.5'],
    ['data-jr-entry-steer', '0.08'],
    ['data-jr-entry-delay-ms', '1000'],
  ]);
  const target = { getAttribute: (name) => attributes.get(name) ?? null };
  const root = {
    querySelector(selector) {
      assert.equal(selector, '[data-jr-entry]');
      return target;
    },
  };
  assert.deepEqual(entryFromMarker(target), markedInitialArrival(root));
  assert.deepEqual(markedInitialArrival(root), {
    target,
    delayMs: 1000,
    approach: { angleRad: 2.24, distancePx: 160, fadeFraction: 0.5 },
    handbrake: { steer: 0.08 },
  });
  attributes.clear();
  assert.deepEqual(markedInitialArrival(root)?.approach, {
    angleRad: 0,
    distancePx: 185,
    fadeFraction: 0.5,
  });
  assert.equal(markedInitialArrival(root)?.delayMs, 0);
  attributes.set('data-jr-entry-distance-px', '-5');
  assert.throws(() => markedInitialArrival(root), /data-jr-entry-distance-px/);
  attributes.delete('data-jr-entry-distance-px');
  attributes.set('data-jr-entry-delay-ms', '-1');
  assert.throws(() => markedInitialArrival(root), /data-jr-entry-delay-ms/);
  assert.equal(markedInitialArrival({ querySelector: () => null }), null);
});

test('the initial entrance delay counts from mount and cancels on disposal', async () => {
  vi.useFakeTimers();
  try {
    const mountedAt = performance.now();
    await vi.advanceTimersByTimeAsync(400);
    const controller = new AbortController();
    const delayed = waitForInitialArrivalDelay(1000, mountedAt, controller.signal);
    let completed = false;
    void delayed.then(() => (completed = true));
    await vi.advanceTimersByTimeAsync(599);
    assert.equal(completed, false);
    await vi.advanceTimersByTimeAsync(1);
    assert.equal(await delayed, true);
    const cancelledController = new AbortController();
    const cancelled = waitForInitialArrivalDelay(
      1000,
      performance.now(),
      cancelledController.signal,
    );
    cancelledController.abort();
    assert.equal(await cancelled, false);
    assert.equal(vi.getTimerCount(), 0);
  } finally {
    vi.useRealTimers();
  }
});

test('the marked target waits for visible, stable layout and respects cancellation', async () => {
  let time = 0;
  let frame = 0;
  const boxes = [
    { x: 700, y: 20, width: 120, height: 60, left: 700, top: 20, right: 820, bottom: 80 },
    { x: 30, y: 20, width: 120, height: 60, left: 30, top: 20, right: 150, bottom: 80 },
    { x: 30, y: 20, width: 120, height: 60, left: 30, top: 20, right: 150, bottom: 80 },
  ];
  const target = { isConnected: true, getBoundingClientRect: () => boxes[Math.min(frame, 2)] };
  vi.stubGlobal('window', { innerWidth: 500, innerHeight: 300 });
  vi.stubGlobal('performance', { now: () => time });
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
  vi.stubGlobal('requestAnimationFrame', (callback) => {
    frame++;
    time += 16;
    queueMicrotask(callback);
  });
  try {
    assert.equal(await waitForInitialArrivalTarget(target, () => false), true);
    assert.equal(frame, 2);
    assert.equal(await waitForInitialArrivalTarget(target, () => true), false);
    target.isConnected = false;
    assert.equal(await waitForInitialArrivalTarget(target, () => false), false);
  } finally {
    vi.unstubAllGlobals();
  }
});
