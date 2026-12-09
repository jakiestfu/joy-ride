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

test('camera measurement noise preserves live liquid fields while authored changes reseed', async () => {
  const { stepElementLiquids } =
    await import('../packages/engine/src/physics/dom-collisions/liquid/liquid-step.ts');
  const { LiquidAuthoring } =
    await import('../packages/engine/src/rendering/fluid/liquid-authoring.ts');
  const { elementRadii } =
    await import('../packages/engine/src/physics/dom-collisions/contact/element-shape.ts');
  vi.stubGlobal('window', { devicePixelRatio: 2 });
  try {
    const fields = new Map();
    let reseeds = 0;
    const liquids = {
      seedShape(id) {
        reseeds++;
        fields.set(id, { id });
        return true;
      },
      fieldForSeed: (id) => fields.get(id),
      removeSeed: (id) => fields.delete(id),
    };
    const authoring = new LiquidAuthoring(liquids, { particleScale: () => 28 }, true);
    const renderer = {
      syncElementLiquids(seeds) {
        authoring.syncElementLiquids(seeds);
        return new Map(); // Test source descriptors without installing a DOM backing.
      },
    };
    const zone = {
      element: {},
      source: { color: 'rgb(225 49 57)', opacity: 1, distanceM: 30 },
      liquidSource: null,
    };
    const state = { liquidElements: [zone], liquidBackings: new Map() };
    const measure = (noise = 0, x = 10, radius = '12px') => {
      zone.rect = { x: x + noise, y: 20 - noise, width: 100 + noise, height: 60 - noise };
      zone.geometry = {
        shape: elementRadii(100, 60, [radius, radius, radius, radius]),
        box: {
          center: { x: x + 50 + noise, y: 50 - noise },
          halfX: { x: 50 + noise, y: 0 },
          halfY: { x: 0, y: 30 - noise },
        },
      };
      stepElementLiquids(state, renderer, [], 1 / 120);
    };
    measure();
    for (let frame = 0; frame < 100; frame++) measure(Math.sin(frame) * 0.012);
    assert.equal(reseeds, 1, 'subpixel camera noise must not erase mixed pigment or deformation');
    measure(0, 12);
    assert.equal(reseeds, 2, 'real element movement still updates its liquid');
    measure(0, 12, '24px');
    assert.equal(reseeds, 3, 'rounded outline edits still update the footprint');
    zone.source = { ...zone.source, color: 'rgb(47 113 255)' };
    measure(0, 12, '24px');
    assert.equal(reseeds, 4, 'authored pigment edits still apply');
    window.devicePixelRatio = 1;
    measure(0, 12, '24px');
    assert.equal(reseeds, 5, 'density changes still rebuild sharp edges');
  } finally {
    vi.unstubAllGlobals();
  }
});
