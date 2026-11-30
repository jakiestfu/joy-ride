import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('object inspector regressions', async () => {
  const previous = Object.fromEntries(
    [
      'window',
      'document',
      'HTMLElement',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'getComputedStyle',
    ].map((key) => [key, globalThis[key]]),
  );
  try {
    const { PageObjects } = await import('../packages/browser/src/page/page-objects.ts');
    const glints = [];
    class Element {
      tagName = 'DIV';
      id = '';
      textContent = '';
      isConnected = true;
      attributes = new Map();
      style = {};
      images = [];
      css = {
        display: 'block',
        backgroundColor: 'rgb(255, 255, 255)',
        backgroundImage: 'none',
        visibility: 'visible',
      };
      rect = { left: 100, top: 200, width: 60, height: 40 };
      matches(selector) {
        return selector === 'img' && this.tagName === 'IMG';
      }
      querySelectorAll(selector) {
        return selector === 'img' ? this.images : [];
      }
      querySelector() {
        return null;
      }
      getAttribute(name) {
        return this.attributes.get(name) ?? null;
      }
      setAttribute(name, value) {
        this.attributes.set(name, value);
      }
      getBoundingClientRect() {
        return this.rect;
      }
      scrollIntoView(options) {
        this.scrolled = options;
      }
      remove() {
        this.isConnected = false;
      }
    }
    vi.stubGlobal('HTMLElement', Element);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    vi.stubGlobal('getComputedStyle', (target) => target.css);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const ant = new Element(),
      image = new Element(),
      heading = new Element(),
      backdrop = new Element();
    image.tagName = 'IMG';
    image.alt = 'Garden ant';
    image.src = image.currentSrc = '/ant.webp';
    ant.images = [image];
    heading.textContent = 'CATCH FIRE';
    let records = [
      { id: 'ant', target: ant, spec: { crushable: true }, revision: 1 },
      { id: 'fire', target: heading, spec: { burnable: true }, revision: 1 },
      { id: 'backdrop', target: backdrop, spec: {}, revision: 1 },
      {
        id: 'disabled',
        target: new Element(),
        spec: { crushable: true, enabled: false },
        revision: 1,
      },
    ];
    const listeners = new Set();
    const registry = {
      get objects() {
        return records;
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    let interrupted = 0;
    const resets = [];
    const inspector = new PageObjects(
      registry,
      {
        interruptFollow: () => interrupted++,
        documentFromViewport: (point) => point,
        flashTargets: (paint) => {
          const path = [];
          paint(
            {
              save() {},
              restore() {},
              beginPath() {},
              closePath() {},
              fill() {},
              moveTo: (x, y) => path.push([x, y]),
              lineTo: (x, y) => path.push([x, y]),
            },
            { x: 0, y: 0 },
          );
          glints.push(path);
        },
      },
      {
        reset(id) {
          if (!records.some((record) => record.id === id && record.spec.enabled !== false))
            return false;
          resets.push(id);
          return true;
        },
        remove(id) {
          const record = records.find(
            (record) => record.id === id && record.spec.enabled !== false,
          );
          if (!record) return false;
          records = records.map((item) =>
            item === record ? { ...item, spec: { ...item.spec, enabled: false } } : item,
          );
          for (const listener of listeners) listener();
          return true;
        },
      },
    );
    const initial = inspector.getSnapshot();
    assert.deepEqual(
      initial.map((object) => object.id),
      ['ant', 'fire'],
      'all enabled simulation objects, excluding decorative-only backgrounds',
    );
    assert.equal(initial[0].preview.image, '/ant.webp');
    assert.equal(initial[0].name, 'Garden ant');
    assert.deepEqual(initial[0].capabilities, ['Crushable']);
    assert.ok(Object.isFrozen(initial) && Object.isFrozen(initial[0].preview));
    inspector.refresh();
    assert.equal(inspector.getSnapshot(), initial, 'unchanged snapshots stay referentially stable');
    let notifications = 0;
    const unsubscribe = inspector.subscribe(() => notifications++);
    for (const listener of listeners) {
      listener();
      listener();
    }
    await Promise.resolve();
    assert.equal(notifications, 1, 'multiple mutations batch into one store notification');
    ant.setAttribute('data-jr-crushed', '');
    inspector.refresh();
    assert.equal(inspector.getSnapshot()[0].state, 'Crushed');
    assert.equal(inspector.reset('ant'), true);
    assert.deepEqual(resets, ['ant'], 'reset forwards exactly the chosen stable identity');
    assert.equal(inspector.getTarget('ant'), ant);
    assert.equal(inspector.reveal('ant'), true);
    assert.equal(ant.scrolled.block, 'center');
    assert.equal(ant.scrolled.behavior, 'instant', 'the target is visible before the glint starts');
    assert.equal(interrupted, 1, 'car following cannot undo a reveal');
    assert.deepEqual(glints, [
      [
        [100, 200],
        [160, 200],
        [160, 240],
        [100, 240],
      ],
    ]);
    assert.equal(inspector.remove('ant'), true);
    assert.deepEqual(
      inspector.getSnapshot().map((object) => object.id),
      ['fire'],
    );
    assert.equal(ant.isConnected, true, 'removing from the simulation leaves the host HTML intact');
    assert.equal(
      records.find((record) => record.id === 'fire').spec.enabled,
      undefined,
      'neighbor remains enabled',
    );
    assert.equal(inspector.remove('ant'), false, 'stale actions safely fail');
    records.push({ id: 'new', target: new Element(), spec: { pushable: true }, revision: 1 });
    for (const listener of listeners) listener();
    assert.deepEqual(
      inspector.getSnapshot().map((object) => object.id),
      ['fire', 'new'],
      'new matching objects appear live',
    );
    unsubscribe();
    inspector.dispose();
    assert.equal(listeners.size, 0);
    assert.equal(inspector.getTarget('fire'), null);
    assert.equal(inspector.reveal('fire'), false);
    assert.equal(inspector.reset('fire'), false);
    assert.equal(inspector.remove('fire'), false);
    console.log(
      'Object inspector passed: active discovery, previews, stable snapshots, live mutations, focused commands, reduced-motion reveal, original DOM retention and complete cleanup.',
    );
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else vi.stubGlobal(key, value);
    }
  }
});
