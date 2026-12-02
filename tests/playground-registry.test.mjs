import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('playground registry regressions', async () => {
  class Observer {
    static instances = new Set();
    constructor(callback) {
      this.callback = callback;
      Observer.instances.add(this);
    }
    observe(root) {
      this.root = root;
    }
    disconnect() {
      this.root = null;
    }
    static notify(target, attributeName) {
      for (const observer of Observer.instances)
        if (observer.root?.contains(target))
          observer.callback([{ type: 'attributes', target, attributeName }]);
    }
  }
  class PageElement extends EventTarget {
    constructor(attributes = {}, children = []) {
      super();
      this.values = new Map(Object.entries(attributes));
      this.children = children;
      this.parentElement = null;
      this.isConnected = true;
      for (const child of children) child.parentElement = this;
    }
    get attributes() {
      return [...this.values].map(([name, value]) => ({ name, value }));
    }
    setAttribute(name, value) {
      this.values.set(name, String(value));
      Observer.notify(this, name);
    }
    removeAttribute(name) {
      this.values.delete(name);
      Observer.notify(this, name);
    }
    contains(target) {
      return this === target || this.children.some((child) => child.contains(target));
    }
    matches(selector) {
      return selector.split(',').some((part) => {
        const simple = part.trim();
        if (simple === 'button:disabled')
          return this.values.get('tag') === 'button' && this.values.has('disabled');
        if (simple === ':hover') return !!this.hovered;
        if (simple.startsWith('.'))
          return (this.values.get('class') ?? '').split(/\s+/).includes(simple.slice(1));
        if (simple.startsWith('#')) return this.values.get('id') === simple.slice(1);
        const match = /^\[([\w-]+)\]$/.exec(simple);
        if (match) return this.values.has(match[1]);
        throw new Error(`Unsupported test selector: ${simple}`);
      });
    }
    querySelectorAll(selector) {
      return this.children.flatMap((child) => [
        ...(child.matches(selector) ? [child] : []),
        ...child.querySelectorAll(selector),
      ]);
    }
    closest(selector) {
      return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
    }
  }
  class HtmlElement extends PageElement {}
  class SvgElement extends PageElement {}
  class SvgRoot extends SvgElement {}
  vi.stubGlobal('HTMLElement', HtmlElement);
  vi.stubGlobal('SVGSVGElement', SvgRoot);
  vi.stubGlobal('Element', PageElement);
  vi.stubGlobal('Node', PageElement);
  vi.stubGlobal('MutationObserver', Observer);
  const root = new HtmlElement();
  vi.stubGlobal('document', root);
  {
    const { PlaygroundRegistry } =
      await import('../packages/engine/src/authoring/bindings/registry.ts');
    const { liquidConfig } = await import('../packages/engine/src/physics/liquid/liquid-config.ts');
    const title = new HtmlElement({
      class: 'title',
      'data-jr-breakable': '',
      'data-jr-burnable': '',
    });
    const hud = new HtmlElement({ 'data-jr-hud': 'speed' });
    const ui = new HtmlElement({ 'data-jr-ui': '' }, [hud]);
    root.children = [title, ui];
    title.parentElement = root;
    ui.parentElement = root;
    const registry = new PlaygroundRegistry(root, {
      liquids: {
        ink: { base: 'paint', color: '#5271ff' },
        second: { base: 'ink', thickness: 0.6 },
      },
      vehicles: {
        artist: { base: 'mazda-mx5-nd-2019', slots: { 1: { action: 'eject', liquid: 'ink' } } },
      },
      objects: { wood: { breakable: { health: 80 }, burnable: { burnSeconds: 12 } } },
    });
    assert.deepEqual(registry.exportBindings(), [], 'built-in attribute discovery is not exported');
    assert.equal(registry.objects.length, 2, 'HUD annotations work inside input-shielding UI');
    const a = new HtmlElement({ 'data-jr-id': 'identity-a', 'data-jr-solid': '' });
    const b = new HtmlElement({ 'data-jr-id': 'identity-b', 'data-jr-solid': '' });
    root.children.push(a, b);
    a.parentElement = root;
    b.parentElement = root;
    Observer.notify(root, 'id');
    assert.equal(registry.get(a).id, 'identity-a');
    assert.equal(registry.get(b).id, 'identity-b');
    a.setAttribute('data-jr-id', 'identity-b');
    assert.equal(
      registry.get(a).id,
      'identity-a',
      'a DOM edit cannot steal an ID owned by another current object',
    );
    assert.equal(registry.get(b).id, 'identity-b', 'the current owner retains its valid stable ID');
    assert.equal(
      new Set(registry.objects.map((object) => object.id)).size,
      registry.objects.length,
    );
    a.setAttribute('data-jr-id', 'identity-a');
    const vector = new SvgRoot(),
      path = new SvgElement();
    root.children.push(vector, path);
    vector.parentElement = root;
    path.parentElement = root;
    const vectorBinding = registry.bind(vector, { breakable: true, burnable: true });
    const pathBinding = registry.bind(path, { solid: true });
    assert.equal(vectorBinding.objects.length, 1, 'SVG root artwork retains break/burn support');
    assert.equal(pathBinding.objects.length, 1, 'bounds and generic HUD targets support Element');
    for (const spec of [
      { liquid: { kind: 'paint' } },
      { trigger: true },
      { crushable: true, solid: false },
      { combustible: true },
      { breakable: true },
    ])
      assert.throws(
        () => registry.bind(path, spec),
        /requires?/,
        'unsupported target/capability combinations fail before binding',
      );
    path.setAttribute('data-jr-trigger', '');
    assert.equal(
      registry.get(path).spec.trigger,
      undefined,
      'an unsupported DOM edit retains the last valid target configuration',
    );
    assert.equal(registry.get(path).spec.solid, true);
    path.removeAttribute('data-jr-trigger');
    const vectorHud = registry.bind(path, { hud: { field: 'speed' } });
    assert.equal(vectorHud.objects.length, 1, 'generic SVG readouts are supported');
    vectorHud.dispose();
    vectorBinding.dispose();
    pathBinding.dispose();
    const id = registry.get(title).id;
    const titles = registry.bind('.title', { burnable: { burnSeconds: 20 } });
    assert.deepEqual(registry.get(title).spec.burnable, { burnSeconds: 20 });
    title.setAttribute('data-jr-burnable', 'false');
    assert.equal(
      registry.get(title).spec.burnable,
      false,
      'explicit attributes override selector defaults',
    );
    const exact = registry.bind(title, { burnable: { burnSeconds: 30 } });
    assert.deepEqual(registry.get(title).spec.burnable, { burnSeconds: 30 });
    assert.equal(
      'ready' in exact,
      false,
      'bindings are synchronous layers, not resource readiness promises',
    );
    exact.replace({ liquid: false });
    assert.equal(
      registry.get(title).spec.burnable,
      false,
      'replace removes only this layer and reveals authored settings',
    );
    assert.equal(
      registry.get(title).spec.liquid,
      false,
      'false explicitly suppresses a lower liquid capability',
    );
    const replaced = registry.get(title);
    assert.throws(() => exact.replace({ combustible: true }), /excludes/);
    assert.equal(registry.get(title), replaced, 'failed replacement is atomic');
    exact.dispose();
    assert.equal(
      registry.get(title).spec.burnable,
      false,
      'binding disposal reveals the lower layer',
    );
    assert.equal(registry.get(title).id, id);
    const form = new HtmlElement({ tag: 'button' });
    root.children.push(form);
    form.parentElement = root;
    const disabled = registry.bind('button:disabled', { solid: true });
    assert.equal(disabled.objects.length, 0);
    form.setAttribute('disabled', '');
    assert.equal(
      disabled.objects.length,
      1,
      'pseudo-class attribute dependencies invalidate live membership',
    );
    form.removeAttribute('disabled');
    assert.equal(disabled.objects.length, 0);
    const hovered = registry.bind(':hover', { solid: true });
    assert.equal(hovered.objects.length, 0);
    form.hovered = true;
    hovered.refresh();
    assert.equal(hovered.objects.length, 1, 'manual refresh reevaluates transient selectors');
    hovered.dispose();
    disabled.dispose();
    const hudConflict = new HtmlElement({ 'data-jr-hud': 'speed' });
    root.children.push(hudConflict);
    hudConflict.parentElement = root;
    assert.throws(() => registry.bind(hudConflict, { breakable: true }), /HUD output/);
    const before = registry.get(title);
    assert.throws(
      () => registry.bind(title, { combustible: true }),
      /excludes/,
      'cross-source conflicts reject JS binding atomically',
    );
    assert.equal(registry.get(title), before);
    title.setAttribute('data-jr-combustible', '');
    assert.equal(registry.get(title), before, 'invalid DOM edit retains last valid object');
    title.removeAttribute('data-jr-combustible');
    registry.update(title, { meta: { tags: ['owned'] } });
    assert(
      Object.isFrozen(registry.get(title).spec.meta.tags),
      'runtime snapshots are deeply immutable',
    );
    const generatorBinding = registry.bind(
      (function* () {
        yield title;
      })(),
      { meta: { source: 'generator' } },
    );
    assert.equal(generatorBinding.objects.length, 1, 'iterables are consumed once');
    assert.equal(registry.get(title).spec.meta.source, 'generator');
    const vehicle = new HtmlElement({ id: 'artist-marker' });
    root.children.push(vehicle);
    vehicle.parentElement = root;
    assert.throws(
      () => registry.bind(vehicle, { vehicle: 'artist' }),
      /unknown option/,
      'vehicles have explicit JS lifetimes, never DOM bindings',
    );
    assert.equal(liquidConfig[registry.resolveLiquid('second')].family, 'paint');
    const kind = registry.resolveLiquid('ink');
    const oilBinding = registry.bind(title, { liquid: { kind: 'oil' } });
    assert.equal(registry.get(title).spec.liquid.kind, 'oil');
    oilBinding.dispose();
    titles.dispose();
    generatorBinding.dispose();
    registry.dispose();
    assert.equal(
      Object.hasOwn(liquidConfig, kind),
      false,
      'scoped material registrations are disposed',
    );
    assert.equal(titles.objects.length, 0);
    const longName = 'a'.repeat(64);
    const longNames = new PlaygroundRegistry(root, { liquids: { [longName]: { base: 'paint' } } });
    assert.equal(
      liquidConfig[longNames.resolveLiquid(longName)].family,
      'paint',
      'valid authored names do not overflow the internal scoped name limit',
    );
    longNames.dispose();
    const materialCount = Object.keys(liquidConfig).length;
    assert.throws(
      () =>
        new PlaygroundRegistry(root, {
          liquids: { created: { base: 'paint' } },
          objects: { broken: { object: 'missing' } },
        }),
      /Unknown object/,
    );
    assert.equal(
      Object.keys(liquidConfig).length,
      materialCount,
      'failed catalog resolution cleans already-created scoped materials',
    );
    console.log(
      'Playground registry passed: mixed-authoring precedence, atomic conflicts, live edits, immutable state, inherited recipes and scoped cleanup.',
    );
  }
});
