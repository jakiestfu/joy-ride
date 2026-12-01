import { test } from 'vitest';
import assert from 'node:assert/strict';
test('auto paint regressions', async () => {
  {
    const { autoPaintColor, autoPaintSize } =
      await import('../packages/engine/src/physics/paint/auto-paint.ts');
    for (const color of [
      '#f00',
      '#1d4ed8',
      '#eab308',
      '#16a34a',
      '#9333ea',
      'rgb(120 40 180)',
      '#8cbcea',
    ])
      assert.equal(autoPaintColor(color), true, color);
    for (const color of [
      'white',
      'black',
      'transparent',
      '#fff',
      '#000',
      '#f7f7f7',
      '#888',
      '#222',
      '#fff0f0',
      '#03020b',
      'rgba(220,40,40,.2)',
      '#1230',
    ])
      assert.equal(autoPaintColor(color), false, color);
    assert.ok(autoPaintSize(120, 60, 1280, 720));
    assert.ok(autoPaintSize(300, 80, 390, 844));
    for (const [w, h] of [
      [1280, 720],
      [900, 600],
      [1200, 80],
      [500, 500],
      [0, 0],
      [3, 40],
    ])
      assert.equal(autoPaintSize(w, h, 1280, 720), false, `${w} × ${h}`);
    assert.equal(
      autoPaintSize(350, 400, 390, 844),
      false,
      'Relative area must protect small screens',
    );
    console.log(
      'Automatic paint classification: saturated colors accepted; neutrals, translucent tints, near white/black, and oversized containers rejected.',
    );
  }
});
