import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('svg viewport regressions', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { createCanvas, Path2D } = require('@napi-rs/canvas');
  {
    const { measureFragments } =
      await import('../packages/engine/src/physics/artwork/artwork-fragments.ts');
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('Path2D', Path2D);
    vi.stubGlobal('getComputedStyle', () => ({ fill: '#fff', fillRule: 'nonzero' }));
    function raster(align, meetOrSlice = 1) {
      const graphic = {
        viewBox: { baseVal: { x: 10, y: 20, width: 100, height: 50 } },
        preserveAspectRatio: { baseVal: { align, meetOrSlice } },
        querySelectorAll: () => [{ getAttribute: () => 'M10 20H110V70H10Z' }],
      };
      const rect = { x: 0, y: 0, width: 200, height: 200 };
      const glyph = {
        character: '',
        base: rect,
        ink: { ...rect },
        offset: { x: 0, y: 0 },
        velocity: { x: 0, y: 0 },
        angle: 0,
        spin: 0,
        detached: false,
        impactCooldown: 0,
      };
      measureFragments({ graphic, color: '#fff', glyphs: [glyph], kind: 'destructible' }, glyph);
      const canvas = glyph.bitmap;
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity,
        top = Infinity,
        right = -1,
        bottom = -1;
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++)
          if (pixels[(y * canvas.width + x) * 4 + 3] > 128) {
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
      return { left, top, width: right - left + 1, height: bottom - top + 1 };
    }
    assert.deepEqual(
      raster(6),
      { left: 0, top: 100, width: 400, height: 200 },
      'Default meet must preserve centered letterboxing',
    );
    assert.deepEqual(
      raster(2),
      { left: 0, top: 0, width: 400, height: 200 },
      'xMinYMin must preserve top alignment',
    );
    assert.deepEqual(
      raster(10),
      { left: 0, top: 200, width: 400, height: 200 },
      'xMaxYMax must preserve bottom alignment',
    );
    assert.deepEqual(
      raster(6, 2),
      { left: 0, top: 0, width: 400, height: 400 },
      'Slice must fill and crop its viewport',
    );
    assert.deepEqual(
      raster(1),
      { left: 0, top: 0, width: 400, height: 400 },
      'Only explicit none may stretch',
    );
    console.log(
      'SVG canvas handoff: real raster bounds preserve viewBox origin, meet/letterboxing, edge alignment, slice and explicit stretching.',
    );
  }
});
