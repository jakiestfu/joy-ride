import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { elementLiquidSource } from '../packages/engine/src/physics/dom-collisions/liquid/liquid.ts';
import { DomLiquidBacking } from '../packages/engine/src/physics/dom-collisions/liquid/liquid-backing.ts';
import { overlayZIndex } from '../packages/engine/src/rendering/scene/page-layers.ts';

test('authored liquids use CSS pigment or their material preset', () => {
  vi.stubGlobal('getComputedStyle', (element) => element.css);
  try {
    const element = {
      css: {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        backgroundImage: 'none',
      },
      parentElement: null,
    };
    const oil = elementLiquidSource(element, { kind: 'oil' });
    assert.deepEqual(oil.color, [5, 8, 9]);
    assert.equal(oil.opacity, 1, 'transparent CSS uses the visible material preset');
    assert.equal(oil.paint, null, 'oil has no paint pigment pickup');

    element.css.backgroundColor = 'rgb(225 49 57)';
    const paint = elementLiquidSource(element, { kind: 'paint' });
    assert.deepEqual(paint.color, [225, 49, 57]);
    assert.equal(paint.paint.color, 'rgb(225 49 57)');
    const override = elementLiquidSource(element, { kind: 'water', color: '#5271ff' });
    assert.deepEqual(override.color, [82, 113, 255]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('liquid backing preserves button content above the canvas and restores authored styles', () => {
  const values = new Map([
    ['background-color', '#0ea5e9'],
    ['z-index', '2'],
  ]);
  const style = {
    getPropertyValue: (name) => values.get(name) ?? '',
    getPropertyPriority: () => '',
    setProperty: (name, value) => values.set(name, value),
    removeProperty: (name) => values.delete(name),
  };
  const element = { style };
  vi.stubGlobal('getComputedStyle', () => ({ position: 'static' }));
  try {
    const backing = new DomLiquidBacking(element);
    assert.equal(values.get('position'), 'relative');
    assert.equal(values.get('z-index'), overlayZIndex('foreground'));
    assert.equal(values.get('background-color'), 'transparent');
    backing.dispose();
    assert.equal(values.has('position'), false);
    assert.equal(values.get('z-index'), '2');
    assert.equal(values.get('background-color'), '#0ea5e9');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('unchanged liquid styles are read once and authored color edits invalidate the cache', () => {
  const values = new Map([['background-color', 'rgb(225 49 57)']]);
  let writes = 0;
  const style = {
    get cssText() {
      return [...values].map(([name, value]) => `${name}:${value}`).join(';');
    },
    getPropertyValue: (name) => values.get(name) ?? '',
    getPropertyPriority: () => '',
    setProperty: (name, value) => {
      writes++;
      values.set(name, value);
    },
    removeProperty: (name) => {
      writes++;
      values.delete(name);
    },
  };
  const element = {
    className: '',
    parentElement: null,
    style,
    getAttribute(name) {
      return name === 'class' ? this.className : name === 'style' ? style.cssText : null;
    },
  };
  vi.stubGlobal('getComputedStyle', () => ({
    position: 'relative',
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    backgroundColor: values.get('background-color'),
    backgroundImage: 'none',
  }));
  try {
    const backing = new DomLiquidBacking(element);
    assert.deepEqual(backing.readSource({ kind: 'paint' }).color, [225, 49, 57]);
    const firstWrites = writes;
    assert.deepEqual(backing.readSource({ kind: 'paint' }).color, [225, 49, 57]);
    assert.equal(writes, firstWrites, 'stable liquid measurement does not toggle CSS fill');
    style.setProperty('background-color', 'rgb(47 113 255)');
    assert.deepEqual(backing.readSource({ kind: 'paint' }).color, [47, 113, 255]);
    backing.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});
