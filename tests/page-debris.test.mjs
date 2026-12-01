import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('page debris regressions', async () => {
  const previousElement = globalThis.Element;
  try {
    const [{ Debris }, { PageDebris }, { parsePlaygroundAttributes }, { validateObjectSpec }] =
      await Promise.all([
        import('../packages/engine/src/effects/debris.ts'),
        import('../packages/browser/src/page/page-debris.ts'),
        import('../packages/engine/src/authoring/bindings/attributes.ts'),
        import('../packages/engine/src/authoring/config/schema.ts'),
      ]);
    let scroll = 0,
      scale = 1;
    class Element {
      isConnected = true;
      bounds = { x: 100, y: 200, width: 200, height: 160 };
      getBoundingClientRect() {
        const b = this.bounds;
        return {
          left: b.x * scale,
          top: (b.y - scroll) * scale,
          right: (b.x + b.width) * scale,
          bottom: (b.y + b.height - scroll) * scale,
          width: b.width * scale,
          height: b.height * scale,
        };
      }
      matches(selector) {
        return selector === '.source';
      }
      querySelectorAll() {
        return [];
      }
    }
    vi.stubGlobal('Element', Element);
    const element = new Element();
    let matches = [element];
    const root = {
      querySelectorAll(selector) {
        if (selector === '[') throw new SyntaxError('Invalid selector');
        return matches;
      },
    };
    const debris = new Debris(),
      diagnostics = [];
    const adapter = new PageDebris(
      debris,
      (point) => ({ x: point.x / scale, y: point.y / scale + scroll }),
      root,
      (error) => diagnostics.push(error),
    );
    const object = {
      target: element,
      spec: { debris: { amount: 10, anchor: 'top', spread: 0, seed: 42 } },
    };
    const objects = [object];
    adapter.sync(objects, true);
    assert.equal(debris.count, 10);
    assert.ok(
      debris.particles.every((p) => p.x === 200 && p.y === 200),
      'HTML top anchor is measured in canonical scene pixels',
    );
    const particle = debris.particles[0];
    scroll = 300;
    scale = 1.5;
    adapter.sync(objects, true);
    assert.equal(debris.particles[0], particle, 'scroll/zoom cannot respawn anchored pieces');
    const handle = adapter.add('.source', { amount: 12, kinds: ['leaf'], spread: 0, seed: 7 });
    assert.equal(debris.count, 12, 'explicit JS source replaces matching HTML source');
    assert.ok(debris.particles.every((p) => p.kind === 'leaf'));
    const initial = structuredClone(debris.particles);
    handle.gust({ x: 300, y: -65 });
    for (let i = 0; i < 120; i++) debris.step(1 / 120);
    assert.ok(debris.particles.some((p, i) => p.x !== initial[i].x || p.z > 0));
    handle.reset();
    assert.deepEqual(debris.particles, initial, 'controller reset restores the seeded source');
    const physical = debris.captureState(),
      sources = adapter.captureState();
    handle.dispose();
    assert.equal(debris.count, 10, 'disposing JS restores the authored source');
    debris.restoreState(physical);
    adapter.restoreState(sources);
    handle.dispose();
    assert.equal(debris.count, 10, 'pre-checkpoint handle can dispose its restored registration');
    object.spec.debris = false;
    adapter.sync(objects, true);
    assert.equal(debris.count, 0, 'explicit false suppresses debris');
    object.spec = { surface: { texture: 'asphalt', dirtiness: 1 } };
    element.bounds.width = 1000;
    element.bounds.height = 600;
    adapter.sync(objects, true);
    assert.equal(debris.count, 0, 'textures never implicitly create physical debris');
    object.spec.debris = { amount: 8, kinds: ['paper'] };
    adapter.sync(objects, true);
    assert.equal(debris.count, 8, 'a textured element can explicitly opt into debris');
    object.spec.debris = false;
    adapter.sync(objects, true);
    assert.equal(debris.count, 0);
    matches = [];
    const future = adapter.add('.source', { amount: 5 });
    assert.equal(debris.count, 0);
    matches = [element];
    adapter.sync(objects, true);
    assert.equal(debris.count, 5, 'future selector matches acquire pieces');
    element.isConnected = false;
    adapter.sync(objects, true);
    assert.equal(debris.count, 0, 'removed elements release all their particles');
    future.dispose();
    adapter.dispose();
    adapter.dispose();
    assert.equal(debris.count, 0);
    assert.deepEqual(diagnostics, []);
    assert.throws(() => adapter.add(element), /disposed/);
    const attrs = (values) => ({
      attributes: Object.entries(values).map(([name, value]) => ({ name, value })),
    });
    const parsed = parsePlaygroundAttributes(
      attrs({
        'data-jr-debris': '',
        'data-jr-debris-amount': '42',
        'data-jr-debris-anchor': 'bottom-left',
        'data-jr-debris-kinds': 'paper, leaf',
        'data-jr-debris-seed': '12',
        'data-jr-debris-spread': '100',
        'data-jr-debris-color': '#af5',
        'data-jr-debris-wind-x': '7',
        'data-jr-debris-wind-y': '-2',
      }),
    );
    assert.equal(validateObjectSpec(parsed).debris.amount, 42);
    assert.deepEqual(parsed.debris.kinds, ['paper', 'leaf']);
    assert.deepEqual(parsed.debris.wind, { x: 7, y: -2 });
    assert.deepEqual(parsePlaygroundAttributes(attrs({ 'data-jr-debris': 'paper leaf' })), {
      debris: { kinds: ['paper', 'leaf'] },
    });
    assert.throws(() => validateObjectSpec({ debris: { kinds: ['confetti'] } }), /debris kind/);
    console.log(
      'Page debris passed: HTML/JS ownership, anchors, future selectors, stable scroll/zoom geometry, gust/reset, checkpoint handles, explicit texture opt-in, disposal and validation.',
    );
  } finally {
    if (previousElement === undefined) delete globalThis.Element;
    else vi.stubGlobal('Element', previousElement);
  }
});
