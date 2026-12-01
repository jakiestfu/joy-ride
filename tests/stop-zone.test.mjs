import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  measureStopZone,
  StopZoneGeometryFrame,
  emptyStopZoneState,
  stepStopZone,
  stopZoneContains,
} from '../packages/engine/src/physics/zones/stop-zones.ts';
test('stop zone regressions', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { DOMMatrix } = require('@napi-rs/canvas');
  const diagonal = Math.SQRT1_2;
  const bay = {
    center: { x: 500, y: 275 },
    halfX: { x: diagonal * 80, y: -diagonal * 80 },
    halfY: { x: diagonal * 42, y: diagonal * 42 },
  };
  assert.equal(stopZoneContains(bay, bay.center), true);
  assert.equal(
    stopZoneContains(bay, { x: 575, y: 350 }),
    false,
    'rotated bay excludes AABB corners',
  );
  assert.equal(stopZoneContains(bay, { x: 800, y: 275 }), false, 'the old lineup is not the bay');
  const beyondEdge = { x: 500 + 90 * diagonal, y: 275 - 90 * diagonal };
  assert.equal(stopZoneContains(bay, beyondEdge), false);
  assert.equal(stopZoneContains(bay, beyondEdge, 20), true, 'departure has boundary hysteresis');
  const skewed = {
    center: { x: 0, y: 0 },
    halfX: { x: 100, y: 20 },
    halfY: { x: 30, y: 50 },
  };
  assert.equal(
    stopZoneContains(skewed, { x: 115, y: 45 }),
    true,
    'scaled/skewed zones use local bounds',
  );
  assert.equal(stopZoneContains(skewed, { x: 0, y: 55 }), false);
  let state = emptyStopZoneState();
  for (let i = 0; i < 10; i++)
    state = stepStopZone(state, true, false, 0, 0.1, { requireExit: true });
  assert.equal(state.stopped, false, 'starting in a require-exit zone cannot park immediately');
  state = stepStopZone(state, false, true, 5, 0.1, { requireExit: true });
  assert.equal(state.departed, true);
  state = stepStopZone(state, true, false, 8, 0.1, { requireExit: true });
  assert.equal(state.stoppedSeconds, 0, 'passing through never counts as stopping');
  state = stepStopZone(state, true, false, 0.8, 0.1);
  assert.equal(state.stoppedSeconds, 0, 'creeping resets the dwell');
  state = stepStopZone(state, true, false, 0, 20);
  assert.equal(state.stopped, false, 'a backgrounded frame cannot instantly satisfy dwell');
  state = stepStopZone(state, true, false, 0, 0.1, { suspended: true });
  assert.equal(state.stoppedSeconds, 0, 'paused/recording time never counts');
  // Measure transformed geometry with real matrix math; zone lifecycle lives in
  // playground-zones-check.ts, shared by parking, UI controls, and pickups.
  const reads = { rect: 0, width: 0, height: 0, matrix: 0 };
  class Zone {
    get offsetWidth() {
      reads.width++;
      return 160;
    }
    get offsetHeight() {
      reads.height++;
      return 84;
    }
    parentElement = null;
    css = {
      transform: 'none',
      rotate: 'none',
      scale: 'none',
      visibility: 'visible',
      display: 'block',
    };
    rect = { left: 0, top: 0, width: 160, height: 84 };
    getBoundingClientRect() {
      reads.rect++;
      return this.rect;
    }
  }
  const oldMatrix = globalThis.DOMMatrixReadOnly;
  const oldStyle = globalThis.getComputedStyle;
  vi.stubGlobal('DOMMatrixReadOnly', function (...args) {
    reads.matrix++;
    return new DOMMatrix(...args);
  });
  const styleReads = new Map();
  vi.stubGlobal('getComputedStyle', (element) => {
    styleReads.set(element, (styleReads.get(element) ?? 0) + 1);
    return element.css;
  });
  try {
    const rotated = new Zone();
    rotated.css.transform = `matrix(${diagonal}, ${-diagonal}, ${diagonal}, ${diagonal}, 0, 0)`;
    rotated.rect = {
      left: 500 - 122 * diagonal,
      top: 275 - 122 * diagonal,
      width: 244 * diagonal,
      height: 244 * diagonal,
    };
    const measured = measureStopZone(rotated);
    assert(measured);
    assert.equal(stopZoneContains(measured, { x: 500, y: 275 }), true);
    assert.equal(
      stopZoneContains(measured, { x: 575, y: 350 }),
      false,
      'rotation rejects AABB corners',
    );
    const parent = new Zone();
    parent.css.rotate = '45deg';
    parent.css.scale = '2';
    const child = new Zone();
    child.parentElement = parent;
    const extent = 244 * diagonal;
    child.rect = { left: 1000 - extent, top: 500 - extent, width: extent * 2, height: extent * 2 };
    const inherited = measureStopZone(child);
    assert(inherited);
    assert.equal(
      stopZoneContains(inherited, { x: 1120, y: 380 }),
      false,
      'ancestor transforms reject AABB corners',
    );
    assert.equal(
      stopZoneContains(inherited, { x: 1100, y: 600 }),
      true,
      'ancestor rotation/scale retain the painted footprint',
    );
    const sibling = new Zone();
    sibling.parentElement = parent;
    sibling.css.rotate = '15deg';
    sibling.css.scale = '0.5 1.5';
    const uncachedSibling = measureStopZone(sibling);
    styleReads.clear();
    Object.assign(reads, { rect: 0, width: 0, height: 0, matrix: 0 });
    const frame = new StopZoneGeometryFrame();
    assert.deepEqual(
      measureStopZone(child, frame),
      inherited,
      'cached ancestor transforms preserve matrix multiplication order',
    );
    assert.deepEqual(measureStopZone(sibling, frame), uncachedSibling);
    assert.deepEqual(
      reads,
      { rect: 2, width: 4, height: 4, matrix: 5 },
      'two sibling measurements have a fixed DOM/matrix read budget',
    );
    assert.equal(
      styleReads.get(parent),
      1,
      'sibling zones read shared ancestor styles only once per frame',
    );
    measureStopZone(child, frame);
    assert.deepEqual(
      reads,
      { rect: 3, width: 6, height: 6, matrix: 6 },
      'a repeated direct measurement reads bounds but reuses parsed transforms',
    );
    assert.equal(styleReads.get(child), 1, 'repeat measurement reuses local transform parsing');
    parent.css.rotate = '30deg';
    assert.deepEqual(
      measureStopZone(child, frame),
      inherited,
      'frame transforms remain a stable snapshot',
    );
    assert.notDeepEqual(
      measureStopZone(child, new StopZoneGeometryFrame()),
      inherited,
      'the next frame sees changed ancestor transforms',
    );
    assert.deepEqual(
      reads,
      { rect: 5, width: 10, height: 10, matrix: 10 },
      'a new frame rebuilds only the target and ancestor transforms',
    );
    assert.equal(styleReads.get(parent), 2, 'each frame revalidates the shared ancestor once');
    child.css.display = 'none';
    assert.equal(measureStopZone(child), null, 'hidden elements have no active geometry');
    child.css.display = 'block';
    child.css.visibility = 'hidden';
    assert.equal(measureStopZone(child), null);
  } finally {
    if (oldMatrix === undefined) delete globalThis.DOMMatrixReadOnly;
    else vi.stubGlobal('DOMMatrixReadOnly', oldMatrix);
    if (oldStyle === undefined) delete globalThis.getComputedStyle;
    else vi.stubGlobal('getComputedStyle', oldStyle);
  }
  console.log(
    'Zone geometry passed: transforms, skew, containment, margin hysteresis, dwell, speed, and suspension.',
  );
});
