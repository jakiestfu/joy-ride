import assert from 'node:assert/strict';
import { test } from 'vitest';

test('embed events preserve listener timing, cleanup, and error reporting', async () => {
  const { EmbedEvents } = await import('../packages/embed/src/controller/events.ts');
  const root = new EventTarget();
  const reported = [];
  let stopped = false;
  const events = new EmbedEvents(
    root,
    (error) => reported.push(error),
    () => stopped,
  );
  const state = { playerId: 'player', focusVehicleId: 'player', player: null, points: 20 };
  const delivered = [];
  const unsubscribe = events.on('state:change', (detail) => delivered.push(detail));
  events.emitStateChange(state);
  assert.deepEqual(delivered, [], 'ordinary API listeners run in a microtask');
  await Promise.resolve();
  assert.deepEqual(delivered, [state]);

  events.emitStateChange(state);
  unsubscribe();
  await Promise.resolve();
  assert.deepEqual(delivered, [state], 'unsubscription also cancels queued delivery');

  const failure = new Error('host listener failed');
  events.on('state:change', () => {
    throw failure;
  });
  events.emitStateChange(state);
  await Promise.resolve();
  assert.deepEqual(reported, [failure]);
  events.on('diagnostic', () => {
    throw new Error('diagnostic reporter failed');
  });
  root.dispatchEvent(new CustomEvent('joyride:diagnostic'));
  await Promise.resolve();
  assert.deepEqual(reported, [failure], 'diagnostic failures do not report recursively');

  let disposed = 0;
  events.on('dispose', () => disposed++);
  stopped = true;
  events.emitDispose();
  assert.equal(disposed, 1, 'dispose listeners run synchronously after stop');
  assert.throws(() => events.on('state:change', () => {}), /disposed/);
  events.clear();
  events.emitDispose();
  assert.equal(disposed, 1, 'cleanup removes active host subscriptions');
});
