import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('skid style regressions', async () => {
  {
    const { backgroundIsDark, skidStyles } =
      await import('../packages/engine/src/rendering/marks/skid-style.ts');
    assert.equal(backgroundIsDark('rgb(23, 25, 28)'), true);
    assert.equal(backgroundIsDark('rgb(233, 233, 229)'), false);
    const stampBrightness = (background, { ink, alphaScale }) => {
      const foreground = [1, 3, 5].map((index) => parseInt(ink.slice(index, index + 2), 16));
      const opacity = 0.28 * alphaScale;
      return background.map((value, index) => value * (1 - opacity) + foreground[index] * opacity);
    };
    const luminance = (rgb) => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    const darkRoad = [32, 35, 39];
    const darkMark = stampBrightness(darkRoad, skidStyles.dark);
    assert.ok(
      luminance(darkMark) - luminance(darkRoad) > 55,
      'skid tread needs visible contrast on the dark road',
    );
    const lightRoad = [222, 223, 219];
    const lightMark = stampBrightness(lightRoad, skidStyles.light);
    assert.ok(
      luminance(lightRoad) - luminance(lightMark) > 50,
      'skid tread needs visible contrast on the light road',
    );
    const { SkidTiles } = await import('../packages/engine/src/rendering/marks/skid-tiles.ts');
    const { Renderer } = await import('../packages/engine/src/rendering/renderer.ts');
    let tileCreates = 0;
    let pathPaints = 0;
    const originalDocument = globalThis.document;
    vi.stubGlobal('document', {
      createElement: () => {
        tileCreates++;
        return { getContext: () => ({ setTransform() {} }) };
      },
    });
    try {
      const tiles = new SkidTiles();
      tiles.add(
        {
          points: [
            { x: 50, y: 50 },
            { x: 60, y: 60 },
          ],
          stamps: [],
          contactStamps: 0,
          widthM: 0.2,
          widthPx: 8,
          opacity: 1,
          nextStamp: 0,
          bounds: { left: 50, right: 60, bottom: 50, top: 60 },
        },
        () => pathPaints++,
      );
      const context = { save() {}, restore() {}, drawImage() {} };
      const render = () => pathPaints++;
      tiles.draw(context, 0, 0, 256, 256, 2, 'dark', 1, render);
      tiles.draw(context, 0, 0, 256, 256, 2, 'dark', 1, render);
      assert.equal(tileCreates, 1, 'page-fixed skid tile should be rasterized once');
      assert.equal(pathPaints, 1, 'settled skid path should not be repainted each frame');
      for (let frame = 0; frame <= 120; frame++) {
        const zoom = 1 - frame / 1000;
        const ratio = Renderer.prototype.rasterPixelRatio.call({
          canvasWorld: true,
          view: { dpr: 2 * zoom, regionScale: zoom },
        });
        tiles.draw(context, 0, 0, 256, 256, ratio, 'dark', 1, render);
      }
      assert.equal(
        tileCreates,
        1,
        'presentation scaling preserves the raster tile instead of rebuilding on every interpolation',
      );
      assert.equal(pathPaints, 1, 'completed tire stamps stay baked throughout scaling');
      tiles.draw(context, 0, 0, 256, 256, 2, 'light', 1, render);
      assert.equal(tileCreates, 2, 'theme change should repaint skid tiles');
    } finally {
      vi.stubGlobal('document', originalDocument);
    }
    console.log('Light and dark skid contrast and tile cache checks passed.');
  }
});
