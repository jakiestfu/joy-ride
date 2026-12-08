import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Engagement } from '../packages/browser/src/session/engagement';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => vi.useRealTimers());

function observe() {
  const emit = vi.fn();
  const engagement = new Engagement(emit);
  return { engagement, emit };
}

test('only activity starts a session; inactivity ends it without counting the idle tail', () => {
  const { engagement, emit } = observe();
  engagement.blur();
  vi.advanceTimersByTime(60_000);
  expect(emit).not.toHaveBeenCalled();
  engagement.activity();
  vi.advanceTimersByTime(5000);
  engagement.activity();
  vi.advanceTimersByTime(29_999);
  expect(emit.mock.calls).toEqual([['engagement:start', null]]);
  vi.advanceTimersByTime(1);
  expect(emit.mock.calls[1]).toEqual(['engagement:stop', { durationSeconds: 5, reason: 'idle' }]);
  vi.advanceTimersByTime(60_000);
  expect(emit).toHaveBeenCalledTimes(2);
  engagement.activity();
  expect(emit.mock.calls[2]).toEqual(['engagement:start', null]);
  engagement.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

test('held controls keep one session alive without creating a timer per frame', () => {
  const { engagement, emit } = observe();
  for (let frame = 0; frame < 3600; frame++) {
    engagement.activity();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1000 / 60);
  }
  expect(emit).toHaveBeenCalledTimes(1);
  engagement.stop('exit');
  expect(emit.mock.calls[1][1]).toMatchObject({ reason: 'exit' });
  expect(emit.mock.calls[1][1].durationSeconds).toBeCloseTo(60, 0);
  engagement.dispose();
  expect(emit).toHaveBeenCalledTimes(2);
});

test('blur gives a grace period; resuming input continues the session', () => {
  const { engagement, emit } = observe();
  engagement.activity();
  vi.advanceTimersByTime(2000);
  engagement.blur();
  vi.advanceTimersByTime(10_000);
  engagement.activity();
  vi.advanceTimersByTime(1000);
  engagement.blur();
  vi.advanceTimersByTime(29_999);
  expect(emit).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(emit.mock.calls[1]).toEqual(['engagement:stop', { durationSeconds: 13, reason: 'blur' }]);
  engagement.dispose();
});

test('a deferred background timer still closes the old session before new input', () => {
  const { engagement, emit } = observe();
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  engagement.activity();
  now = 2500;
  engagement.blur();
  now = 40_000;
  engagement.activity();
  expect(emit.mock.calls).toEqual([
    ['engagement:start', null],
    ['engagement:stop', { durationSeconds: 2.5, reason: 'blur' }],
    ['engagement:start', null],
  ]);
  engagement.dispose();
});

test('exit and disposal end once, with fractional seconds and no pending timers', () => {
  const { engagement, emit } = observe();
  engagement.activity();
  vi.advanceTimersByTime(1250);
  engagement.stop('exit');
  engagement.stop('exit');
  expect(emit.mock.calls[1]).toEqual([
    'engagement:stop',
    { durationSeconds: 1.25, reason: 'exit' },
  ]);
  engagement.activity();
  vi.advanceTimersByTime(500);
  engagement.dispose();
  engagement.dispose();
  engagement.activity();
  expect(emit.mock.calls[3]).toEqual([
    'engagement:stop',
    { durationSeconds: 0.5, reason: 'dispose' },
  ]);
  expect(emit).toHaveBeenCalledTimes(4);
  expect(vi.getTimerCount()).toBe(0);
});

test('a start listener may dispose immediately without leaving a timer', () => {
  const engagement = new Engagement((event) => {
    if (event === 'engagement:start') engagement.dispose();
  });
  engagement.activity();
  expect(vi.getTimerCount()).toBe(0);
});

test('deferred blur and disposal never inflate duration with an expired idle tail', () => {
  const { engagement, emit } = observe();
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  engagement.activity();
  now = 1500;
  engagement.activity();
  now = 40_000;
  engagement.blur();
  expect(emit.mock.calls[1]).toEqual(['engagement:stop', { durationSeconds: 1.5, reason: 'idle' }]);
  engagement.activity();
  now = 80_000;
  engagement.dispose();
  expect(emit.mock.calls[3]).toEqual([
    'engagement:stop',
    { durationSeconds: 0, reason: 'dispose' },
  ]);
  expect(vi.getTimerCount()).toBe(0);
});
