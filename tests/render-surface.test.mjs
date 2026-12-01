import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { RenderCamera } from '../packages/engine/src/rendering/scene/render-camera.ts';
import { RenderSurface } from '../packages/engine/src/rendering/render-surface.ts';
import { invalidatePageScroll } from '../packages/engine/src/rendering/scene/page-scroll.ts';

test('absolute overlay follows document scroll while retaining a viewport-sized bitmap', () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const canvas = {
    width: 0,
    height: 0,
    style: { position: '', left: '', top: '', translate: '', width: '', height: '' },
    getContext: () => ({ setTransform() {}, clearRect() {} }),
  };
  const viewport = {
    innerWidth: 800,
    innerHeight: 600,
    scrollX: 20,
    scrollY: 40,
    devicePixelRatio: 2,
  };
  vi.stubGlobal('window', viewport);
  vi.stubGlobal('document', { documentElement: { scrollWidth: 1200, scrollHeight: 2400 } });
  try {
    const camera = new RenderCamera(true, false, () => {});
    const surface = new RenderSurface(canvas, camera, true, false);
    surface.setAbsoluteViewport();
    surface.resize();
    surface.clear();
    assert.equal(canvas.style.position, 'absolute');
    assert.equal(canvas.style.left, '0px');
    assert.equal(canvas.style.top, '0px');
    assert.equal(canvas.style.translate, '20px 40px');
    const { width, height } = canvas;
    viewport.scrollY = 160;
    invalidatePageScroll();
    surface.clear();
    assert.equal(canvas.style.translate, '20px 160px');
    assert.equal(canvas.width, width);
    assert.equal(canvas.height, height);
    canvas.offsetParent = {
      clientLeft: 0,
      clientTop: 0,
      getBoundingClientRect: () => ({ left: 16 - viewport.scrollX, top: 12 - viewport.scrollY }),
    };
    surface.setAbsoluteViewport();
    assert.equal(canvas.style.translate, '4px 148px');
    surface.dispose();
    assert.equal(canvas.style.position, '');
  } finally {
    invalidatePageScroll();
    if (previousWindow === undefined) delete globalThis.window;
    else vi.stubGlobal('window', previousWindow);
    if (previousDocument === undefined) delete globalThis.document;
    else vi.stubGlobal('document', previousDocument);
  }
});

test('locked camera composes from a separate scene canvas and restores direct drawing', () => {
  const calls = [];
  const makeCanvas = () => {
    const context = {
      setTransform() {},
      clearRect() {},
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      drawImage(source) {
        calls.push(source);
      },
    };
    return {
      clientWidth: 800,
      clientHeight: 600,
      width: 0,
      height: 0,
      style: {},
      getContext: () => context,
      context,
    };
  };
  const output = makeCanvas();
  const scene = makeCanvas();
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  vi.stubGlobal('window', { devicePixelRatio: 2 });
  vi.stubGlobal('document', { createElement: () => scene });
  try {
    const camera = new RenderCamera(false, true, () => {});
    camera.regionScale = 0.5;
    camera.cameraLock = true;
    const surface = new RenderSurface(output, camera, false, true);
    surface.resize();
    assert.equal(surface.context, scene.context);
    assert.ok(output.width > 0 && scene.width > 0);
    surface.presentLockedCamera();
    assert.deepEqual(calls, [scene]);

    camera.cameraLock = false;
    surface.resize();
    assert.equal(surface.context, output.context);
    surface.dispose();
    assert.equal(scene.width, 1);
    assert.equal(scene.height, 1);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else vi.stubGlobal('window', previousWindow);
    if (previousDocument === undefined) delete globalThis.document;
    else vi.stubGlobal('document', previousDocument);
  }
});
