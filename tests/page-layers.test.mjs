import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('page layers regressions', async () => {
  const previous = Object.fromEntries(
    ['document', 'HTMLElement', 'MutationObserver', 'getComputedStyle'].map((key) => [
      key,
      globalThis[key],
    ]),
  );
  try {
    const { overlayLayers, overlayZIndex, installPageLayers } =
      await import('../packages/engine/src/rendering/scene/page-layers.ts');
    assert.ok(overlayLayers.world < overlayLayers.foreground);
    assert.ok(overlayLayers.foreground < overlayLayers.backdrop);
    assert.ok(overlayLayers.backdrop < overlayLayers.controls);
    assert.ok(overlayLayers.controls < overlayLayers.dialogBackdrop);
    assert.ok(overlayLayers.dialogBackdrop < overlayLayers.dialog);
    assert.equal(overlayZIndex('foreground'), 'calc(var(--joy-ride-z-index, 1) + 1)');
    class Element {
      attributes = new Map();
      values = new Map();
      priorities = new Map();
      cssPosition = 'static';
      style = {
        getPropertyPriority: (name) => this.priorities.get(name) ?? '',
        setProperty: (name, value, priority = '') => {
          this.values.set(name, value);
          this.priorities.set(name, priority);
        },
        removeProperty: (name) => {
          this.values.delete(name);
          this.priorities.delete(name);
        },
      };
      constructor() {
        Object.defineProperties(this.style, {
          position: { get: () => this.values.get('position') ?? '' },
          zIndex: { get: () => this.values.get('z-index') ?? '' },
        });
      }
      getAttribute(name) {
        return this.attributes.get(name) ?? null;
      }
      setAttribute(name, value) {
        this.attributes.set(name, value);
      }
      removeAttribute(name) {
        this.attributes.delete(name);
      }
    }
    const nav = new Element();
    nav.cssPosition = 'fixed';
    nav.style.setProperty('z-index', '100', 'important');
    nav.setAttribute('data-jr-ui', 'navigation');
    const body = new Element(),
      root = new Element();
    let matches = [nav];
    let selector;
    let observer;
    vi.stubGlobal('HTMLElement', Element);
    vi.stubGlobal('document', {
      body,
      documentElement: root,
      querySelectorAll: (value) => {
        selector = value;
        return matches;
      },
    });
    vi.stubGlobal('getComputedStyle', (element) => ({
      position: element.style.position || element.cssPosition,
      zIndex: element.style.zIndex || 'auto',
    }));
    vi.stubGlobal(
      'MutationObserver',
      class {
        constructor(callback) {
          observer = { callback, options: null };
          this.state = observer;
        }
        observe(_target, options) {
          this.state.options = options;
        }
        disconnect() {}
      },
    );
    const layers = installPageLayers();
    assert.equal(selector, '[data-jr-foreground]');
    assert.equal(nav.style.zIndex, '100', 'the host’s explicit layer is preserved');
    assert.equal(nav.style.getPropertyPriority('z-index'), 'important');
    assert.equal(nav.style.position, '', 'existing fixed positioning stays in the stylesheet');
    assert.equal(nav.getAttribute('data-jr-ui'), '');
    const toolbar = new Element();
    matches = [nav, toolbar];
    observer.callback();
    await Promise.resolve();
    assert.equal(toolbar.style.position, 'relative', 'static nodes become positioned');
    assert.equal(toolbar.style.zIndex, overlayZIndex('foreground'), 'new UI joins the layer');
    matches = [toolbar];
    observer.callback();
    await Promise.resolve();
    assert.equal(nav.style.zIndex, '100', 'removed matches regain their original styles');
    assert.equal(nav.style.getPropertyPriority('z-index'), 'important');
    assert.equal(nav.getAttribute('data-jr-ui'), 'navigation');
    const overlapping = installPageLayers();
    layers.dispose();
    assert.equal(
      toolbar.style.zIndex,
      overlayZIndex('foreground'),
      'another overlay still owns this layer',
    );
    overlapping.dispose();
    assert.equal(toolbar.style.position, '');
    assert.equal(toolbar.style.zIndex, '');
    assert.equal(toolbar.getAttribute('data-jr-ui'), null);
    layers.refresh();
    assert.equal(toolbar.style.zIndex, '', 'disposed layers cannot restyle elements');
    matches = [nav, body, root];
    const custom = installPageLayers('#navigation, [data-pinned]');
    assert.equal(selector, '#navigation, [data-pinned]');
    assert.ok(observer.options.attributeFilter.includes('data-pinned'));
    assert.equal(body.style.zIndex, '', 'document roots are never promoted over the game');
    assert.equal(root.style.zIndex, '');
    custom.dispose();
    console.log(
      'Page layers passed: semantic ordering, configurable base, selector promotion, dynamic UI, original styles and cleanup.',
    );
  } finally {
    Object.entries(previous).forEach(([key, value]) => vi.stubGlobal(key, value));
  }
});
