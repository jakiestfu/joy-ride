import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('surface tone regressions', async () => {
  class Element {
    constructor(backgroundColor, opacity = '1', attributes = {}, parentElement = null) {
      this.css = { backgroundColor, opacity };
      this.attributes = attributes;
      this.parentElement = parentElement;
    }
    getAttribute(name) {
      return this.attributes[name] ?? null;
    }
    closest(selector) {
      return selector.split(',').some((part) => Object.hasOwn(this.attributes, part.slice(1, -1)))
        ? this
        : (this.parentElement?.closest(selector) ?? null);
    }
  }
  let hits = [];
  vi.stubGlobal('HTMLElement', Element);
  vi.stubGlobal('getComputedStyle', (element) => element.css);
  vi.stubGlobal('document', { elementsFromPoint: () => hits });
  {
    const { surfaceToneAtViewportPoint, PageSurfaceTones } =
      await import('../packages/engine/src/rendering/scene/surface-tone.ts');
    const point = { x: 0, y: 0 };
    const white = new Element('rgb(255 255 255)'),
      black = new Element('rgb(0 0 0)');
    hits = [new Element('rgba(0, 0, 0, 0.1)'), white];
    assert.equal(
      surfaceToneAtViewportPoint(point),
      false,
      'a faint black tint over white remains light',
    );
    hits = [new Element('rgba(0, 0, 0, 0.9)'), white];
    assert.equal(surfaceToneAtViewportPoint(point), true);
    hits = [new Element('rgb(100% 100% 100% / 60%)'), black];
    assert.equal(
      surfaceToneAtViewportPoint(point),
      false,
      'modern CSS alpha notation composites over the real ground',
    );
    hits = [new Element('rgba(0, 0, 0, 0.4)'), new Element('rgba(0, 0, 0, 0.4)'), white];
    assert.equal(
      surfaceToneAtViewportPoint(point),
      true,
      'multiple translucent layers combine before classification',
    );
    const panel = new Element('rgb(255 0 0)', '0.5', {}, white);
    const child = new Element('rgb(0 0 0)', '1', {}, panel);
    hits = [child, panel, white];
    assert.equal(
      surfaceToneAtViewportPoint(point),
      false,
      'CSS group opacity fades the composited child, not each background independently',
    );
    hits = [new Element('rgb(0 0 0)', '1', { 'data-jr-ui': '' }), white];
    assert.equal(
      surfaceToneAtViewportPoint(point),
      true,
      'authored UI backgrounds remain visible ground',
    );
    const overlay = new Element('rgb(0 0 0)', '1', { 'data-jr-overlay': '' });
    hits = [new Element('rgb(0 0 0)', '1', {}, overlay), overlay, white];
    assert.equal(
      surfaceToneAtViewportPoint(point),
      false,
      'engine-owned overlays never change vehicle appearance',
    );
    hits = [
      new Element('rgb(255 255 255)', '1', {
        'data-jr-surface': 'grid',
        'data-jr-surface-tone': 'dark',
      }),
    ];
    assert.equal(
      surfaceToneAtViewportPoint(point),
      false,
      'removed texture attributes cannot override the actual background color',
    );
    hits = [new Element('rgb(255 255 255)', '1', { 'data-jr-surface-tone': 'dark' })];
    assert.equal(surfaceToneAtViewportPoint(point), false, 'tone hints belong to real textures');
    hits = [new Element('transparent')];
    assert.equal(surfaceToneAtViewportPoint(point), null);
    assert.equal(
      new PageSurfaceTones().at({}, point, true),
      true,
      'transparent pages retain their declared fallback',
    );
    console.log(
      'Surface tone passed: composited alpha, opacity groups, authored UI, engine overlay exclusion and ordinary CSS backgrounds.',
    );
  }
});
