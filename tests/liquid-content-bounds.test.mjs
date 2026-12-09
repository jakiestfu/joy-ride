import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { elementRadii } from '../packages/engine/src/physics/dom-collisions/contact/element-shape.ts';
import { stepElementLiquids } from '../packages/engine/src/physics/dom-collisions/liquid/liquid-step.ts';

test('SVG liquid coverage includes the promoted host in document coordinates and caches measurements', () => {
  let reads = 0;
  class Shape {
    ownerSVGElement = {
      getBoundingClientRect() {
        reads++;
        return { left: 100, top: 75, width: 100, height: 80 };
      },
    };
    getBoundingClientRect() {
      reads++;
      return { left: 125, top: 100, width: 40, height: 30 };
    }
    getAttribute() {
      return null;
    }
  }
  vi.stubGlobal('SVGGeometryElement', Shape);
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  try {
    const geometry = () => ({
      shape: elementRadii(80, 60, ['0', '0', '0', '0']),
      box: { center: { x: 240, y: 330 }, halfX: { x: 40, y: 0 }, halfY: { x: 0, y: 30 } },
    });
    const zone = {
      element: new Shape(),
      rect: { x: 200, y: 300, width: 80, height: 60 },
      geometry: geometry(),
      source: { color: 'rgb(215 184 250)', opacity: 1, distanceM: 30 },
      liquidSource: null,
    };
    const state = { liquidElements: [zone], liquidBackings: new Map() };
    let seeds;
    const renderer = {
      syncElementLiquids(value) {
        seeds = value;
        return new Map();
      },
    };
    stepElementLiquids(state, renderer, [], 0);
    const first = seeds[0];
    assert.deepEqual(first.bounds, zone.rect, 'the liquid footprint keeps its original bounds');
    assert.deepEqual(first.contentBounds, { x: 150, y: 250, width: 200, height: 160 });
    stepElementLiquids(state, renderer, [], 0);
    assert.equal(seeds[0], first);
    assert.equal(reads, 2, 'unchanged frames do not remeasure native SVG coverage');
    zone.geometry = geometry();
    stepElementLiquids(state, renderer, [], 0);
    assert.equal(seeds[0], first, 'equivalent periodic measurements preserve live SVG paint');
    stepElementLiquids(state, renderer, [], 0);
    assert.equal(reads, 4, 'equivalent measurements are checked once, not on every physics step');
    zone.geometry = geometry();
    zone.element.ownerSVGElement.getBoundingClientRect = () => ({
      left: 150,
      top: 125,
      width: 50,
      height: 45,
    });
    stepElementLiquids(state, renderer, [], 0);
    assert.deepEqual(
      seeds[0].contentBounds,
      { x: 200, y: 300, width: 150, height: 140 },
      'coverage also retains a wet fill that extends outside the SVG viewport',
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
