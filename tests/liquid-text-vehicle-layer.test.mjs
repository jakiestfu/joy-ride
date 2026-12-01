import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { LiquidTextVehicleLayer } from '../packages/engine/src/rendering/fluid/liquid-text-vehicle-layer.ts';
import { invalidatePageScroll } from '../packages/engine/src/rendering/scene/page-scroll.ts';

test('text occlusion follows its document point inside a positioned body', () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const viewport = { scrollX: 0, scrollY: 100 };
  const canvas = {
    width: 0,
    height: 0,
    dataset: {},
    style: {},
    setAttribute() {},
    getContext: () => ({
      setTransform() {},
      clearRect() {},
      save() {},
      restore() {},
      translate() {},
    }),
    remove() {},
  };
  vi.stubGlobal('window', viewport);
  vi.stubGlobal('document', {
    body: {
      clientLeft: 0,
      clientTop: 0,
      getBoundingClientRect: () => ({ left: 16, top: -88 }),
      append() {},
    },
    createElement: () => canvas,
  });
  try {
    const layer = new LiquidTextVehicleLayer();
    layer.setAbsoluteViewport();
    layer.setBounds([{ x: 100, y: 200, width: 100, height: 80 }]);
    layer.resize(800, 600, 1, 1);
    layer.draw(
      (point) => ({ x: point.x, y: point.y - viewport.scrollY }),
      [{ point: { x: 140, y: 140 }, radius: 30 }],
      { x: 0, y: 0 },
      () => {},
    );
    assert.equal(canvas.style.position, 'absolute');
    assert.equal(canvas.style.left, '0');
    assert.equal(canvas.style.top, '0');
    assert.equal(canvas.style.translate, '84px 188px');
    layer.dispose();
  } finally {
    invalidatePageScroll();
    if (previousWindow === undefined) delete globalThis.window;
    else vi.stubGlobal('window', previousWindow);
    if (previousDocument === undefined) delete globalThis.document;
    else vi.stubGlobal('document', previousDocument);
  }
});
