import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { validatePlaygroundTarget } from '../packages/engine/src/authoring/bindings/registry.ts';
import {
  measureElementBox,
  elementContains,
} from '../packages/engine/src/physics/dom-collisions/contact/element-shape.ts';
import { elementTirePaint } from '../packages/engine/src/physics/dom-collisions/presentation/paint.ts';
import { DomLiquidBacking } from '../packages/engine/src/physics/dom-collisions/liquid/liquid-backing.ts';

test('SVG shape fills seed and hide the same paint field as HTML elements', () => {
  class SvgShape {
    parentElement = null;
    values = new Map();
    style = {
      get cssText() {
        return [...shape.values].map(([name, value]) => `${name}:${value}`).join(';');
      },
      getPropertyValue: (name) => this.values.get(name) ?? '',
      getPropertyPriority: () => '',
      setProperty: (name, value) => this.values.set(name, value),
      removeProperty: (name) => this.values.delete(name),
    };
    getAttribute(name) {
      return name === 'fill' ? '#e03139' : name === 'style' ? this.style.cssText : null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 100 };
    }
    getScreenCTM() {
      return { inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) };
    }
    isPointInFill(point) {
      return Math.hypot(point.x - 50, point.y - 50) <= 40;
    }
  }
  const shape = new SvgShape();
  vi.stubGlobal('SVGGeometryElement', SvgShape);
  vi.stubGlobal('getComputedStyle', (element) => ({
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    fill: element.values.get('fill') ?? 'rgb(224 49 57)',
    backgroundImage: 'none',
  }));
  try {
    assert.doesNotThrow(() => validatePlaygroundTarget(shape, { liquid: { kind: 'paint' } }));
    const geometry = measureElementBox(
      shape,
      { x: 0, y: 0 },
      {
        scale: 1,
        viewportRectToDocument: (rect) => ({
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        }),
      },
    );
    assert(geometry);
    assert(elementContains(geometry, { x: 50, y: 50 }));
    assert(!elementContains(geometry, { x: 5, y: 5 }), 'paint follows the SVG fill, not its box');
    assert.equal(elementTirePaint(shape)?.color, 'rgb(224 49 57)');
    const backing = new DomLiquidBacking(shape);
    assert.equal(shape.values.get('fill'), 'transparent');
    assert.deepEqual(backing.readSource({ kind: 'paint' })?.color, [224, 49, 57]);
    assert.equal(shape.values.get('fill'), 'transparent');
    backing.dispose();
    assert.equal(shape.values.has('fill'), false);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('auto paint clips a full SVG rect to an object-bounding-box path', () => {
  const identity = {
    a: 1,
    b: 0,
    c: 0,
    d: 1,
    e: 0,
    f: 0,
    inverse() {
      return this;
    },
    multiply() {
      return this;
    },
  };
  const path = {
    tagName: 'path',
    getScreenCTM: () => identity,
    isPointInFill: ({ x, y }) => Math.hypot(x - 0.5, y - 0.5) < 0.4,
  };
  const clip = {
    id: 'blob',
    outerHTML: '<clipPath id="blob" clipPathUnits="objectBoundingBox"><path /></clipPath>',
    getAttribute: (name) => (name === 'clipPathUnits' ? 'objectBoundingBox' : null),
    querySelectorAll: () => [path],
  };
  class ClippedRect {
    parentElement = null;
    ownerSVGElement = { querySelectorAll: () => [clip] };
    getAttribute() {
      return null;
    }
    getBoundingClientRect() {
      return { left: 19, top: 17, width: 190, height: 152 };
    }
    getBBox() {
      return { x: 19, y: 17, width: 190, height: 152 };
    }
    getScreenCTM() {
      return identity;
    }
    isPointInFill({ x, y }) {
      return x >= 19 && x <= 209 && y >= 17 && y <= 169;
    }
  }
  const rect = new ClippedRect();
  let masked = false;
  vi.stubGlobal('SVGGeometryElement', ClippedRect);
  vi.stubGlobal('getComputedStyle', (element) => ({
    clipPath: element === rect ? 'url("#blob")' : 'none',
    maskImage: element === rect && masked ? 'url("#mask")' : 'none',
    display: 'block',
    visibility: 'visible',
  }));
  try {
    const measure = () =>
      measureElementBox(
        rect,
        { x: 0, y: 0 },
        {
          scale: 1,
          viewportRectToDocument: ({ left, top, width, height }) => ({
            x: left,
            y: top,
            width,
            height,
          }),
        },
      );
    const geometry = measure();
    assert(geometry);
    assert(elementContains(geometry, { x: 114, y: 93 }), 'center is within the blob');
    assert(!elementContains(geometry, { x: 22, y: 20 }), 'rect corner outside the clip stays dry');
    assert.equal(JSON.parse(geometry.visibleSignature)[0], clip.outerHTML);
    masked = true;
    assert.equal(measure(), null, 'unsupported masks preserve the source SVG instead of a box');
  } finally {
    vi.unstubAllGlobals();
  }
});
