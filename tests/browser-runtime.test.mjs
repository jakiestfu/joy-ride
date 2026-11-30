import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('browser runtime regressions', async () => {
  const originalError = console.error;
  const failures = [];
  console.error = (...error) => failures.push(error);
  try {
    const { BrowserResources, BrowserRuntime } =
      await import('../packages/browser/src/browser-runtime.ts');
    const order = [];
    const resources = new BrowserResources();
    resources.own(() => order.push('first'));
    resources.own(() => {
      order.push('throw');
      throw new Error('expected release failure');
    });
    resources.own(() => order.push('last'));
    const transferred = () => order.push('transferred');
    resources.own(transferred);
    resources.disown(transferred);
    const target = new EventTarget();
    let delivered = 0;
    resources.listen(target, 'probe', () => delivered++);
    target.dispatchEvent(new Event('probe'));
    resources.dispose();
    resources.dispose();
    target.dispatchEvent(new Event('probe'));
    assert.deepEqual(
      order,
      ['last', 'throw', 'first'],
      'transferred resources stay owned elsewhere and one failed release cannot skip the rest',
    );
    assert.equal(delivered, 1, 'listeners are detached during release');
    resources.own(() => order.push('late'));
    assert.equal(order.at(-1), 'late', 'late acquisitions are immediately released after disposal');
    let disposedWorld = 0;
    const runtime = new BrowserRuntime({
      dispose() {
        disposedWorld++;
        throw new Error('expected world cleanup failure');
      },
    });
    let cancelled = 0;
    vi.stubGlobal('requestAnimationFrame', () => 17);
    vi.stubGlobal('cancelAnimationFrame', (id) => {
      assert.equal(id, 17);
      cancelled++;
    });
    const loop = runtime.clock(
      () => false,
      () => {},
      () => {},
    );
    loop.start();
    runtime.dispose();
    runtime.dispose();
    assert.equal(disposedWorld, 1);
    assert.equal(cancelled, 1, 'clock is stopped even when another release fails');
    assert.throws(
      () =>
        runtime.clock(
          () => false,
          () => {},
          () => {},
        ),
      /disposed/,
    );
    assert.equal(
      failures.length,
      2,
      'cleanup failures are reported once without interrupting release',
    );
    console.log(
      'Browser resource lifecycle passed: reverse-order cleanup, failed releases, listener removal, late acquisition and idempotent runtime disposal.',
    );
  } finally {
    console.error = originalError;
  }
});
