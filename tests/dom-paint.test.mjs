import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('dom paint regressions', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { createCanvas } = require('@napi-rs/canvas');
  const previous = Object.fromEntries(
    ['document', 'window', 'HTMLElement', 'getComputedStyle', 'MutationObserver'].map((key) => [
      key,
      globalThis[key],
    ]),
  );
  try {
    let reads = 0,
      candidates = [];
    class Element {
      css = {
        backgroundColor: 'rgb(128, 0, 128)',
        backgroundImage: 'none',
        opacity: '1',
        display: 'block',
        visibility: 'visible',
        position: 'static',
      };
      attributes = new Map();
      hints = new Map();
      style = {
        getPropertyValue: (name) => this.hints.get(name) ?? '',
        getPropertyPriority: () => '',
        setProperty: (name, value) => this.hints.set(name, value),
        removeProperty: (name) => this.hints.delete(name),
      };
      rect = { left: 10, top: 20, width: 100, height: 60 };
      parentElement = null;
      isConnected = true;
      getAttribute(name) {
        return this.attributes.get(name) ?? null;
      }
      hasAttribute(name) {
        return this.attributes.has(name);
      }
      getBoundingClientRect() {
        return this.rect;
      }
      closest() {
        return this.ui ? this : null;
      }
    }
    vi.stubGlobal('HTMLElement', Element);
    vi.stubGlobal('window', { scrollX: 0, scrollY: 0 });
    vi.stubGlobal('document', {
      body: new Element(),
      createElement: (tag) => {
        assert.equal(tag, 'canvas');
        return createCanvas(1, 1);
      },
      querySelectorAll: (selector) => {
        return selector === '.foo' ? candidates : [];
      },
    });
    vi.stubGlobal('getComputedStyle', (element) => {
      reads++;
      return element.css;
    });
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const [
      { DomCollisions },
      { elementTirePaint, paintColor },
      { VehicleEntity },
      { Simulation },
      { applyVehicleLiquidContacts },
      { GroundLiquids },
      { LiquidLayer },
    ] = await Promise.all([
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/physics/dom-collisions/presentation/paint.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/rendering/vehicle/vehicle-liquid-contact.ts'),
      import('../packages/engine/src/rendering/fluid/ground-liquids.ts'),
      import('../packages/engine/src/rendering/fluid/liquid-layer.ts'),
    ]);
    assert.equal(paintColor('purple').color, 'rgb(128 0 128)');
    assert.equal(paintColor('nonsense'), null);
    assert.equal(paintColor('transparent'), null);
    assert.equal(paintColor('rgb(50% 0% 100% / 50%)').alpha, 0.5);
    const purple = new Element();
    purple.attributes.set('class', 'foo');
    candidates = [purple];
    const original = JSON.stringify({
      css: purple.css,
      attributes: [...purple.attributes],
      style: purple.style,
    });
    const scene = new DomCollisions();
    const subscriptions = new Set();
    const registry = {
      get objects() {
        return candidates.map((target) => ({ id: 'purple', target, spec: {} }));
      },
      get(target) {
        return this.objects.find((object) => object.target === target);
      },
      subscribe(listener) {
        subscriptions.add(listener);
        return () => subscriptions.delete(listener);
      },
    };
    scene.setPlayground(registry);
    scene.autoPaint = {
      geometryRevision: 0,
      get elements() {
        return candidates;
      },
      has(element) {
        return candidates.includes(element);
      },
      dispose() {},
      refresh() {},
    };
    scene.scan(1000);
    assert.equal(
      purple.hints.get('transition'),
      'none',
      'paint discovery disables transitions before first contact',
    );
    const before = reads;
    const sources = scene.tirePaintAt([
      { x: 50, y: 40 },
      { x: 130, y: 40 },
    ]);
    assert.equal(sources[0].color, 'rgb(128 0 128)');
    assert.equal(sources[1], null);
    for (let i = 0; i < 120; i++) scene.tirePaintAt([{ x: 50, y: 40 }]);
    assert.equal(reads, before, 'wheel sampling never reads CSS/layout');
    assert.equal(
      registry.get(purple).spec.trigger,
      undefined,
      'paint does not add an activation capability',
    );
    assert.equal(
      'toggleables' in scene,
      false,
      'contact geometry does not own a separate click system',
    );
    assert.equal(scene.crushables.length, 0);
    assert.equal(scene.runs.length, 0);
    assert.equal(
      JSON.stringify({ css: purple.css, attributes: [...purple.attributes], style: purple.style }),
      original,
    );
    const vehicle = new VehicleEntity('paint-test', new Simulation());
    applyVehicleLiquidContacts(
      vehicle,
      [],
      [
        { x: 50, y: 40 },
        { x: 130, y: 40 },
      ],
      0,
      40,
      true,
      true,
      sources,
    );
    assert.equal(vehicle.tirePaint.coating(0).color, 'rgb(128 0 128)');
    assert.equal(vehicle.tirePaint.coating(1), null, 'each wheel picks up its own contact');
    assert.equal(
      vehicle.tirePaint.marks.length,
      0,
      'pickup does not paint a tread across the source button',
    );
    assert.equal(vehicle.sim.car.oilGripFactor, 1, 'paint pickup changes no traction');
    vehicle.tirePaint.step([15]);
    assert.equal(vehicle.tirePaint.coating(0).remaining, 15);
    vehicle.tirePaint.track(0, { x: 150, y: 40 }, 0, 0.2, 40);
    assert.equal(vehicle.tirePaint.marks.at(-1).color, 'rgb(128 0 128)');
    assert.ok(vehicle.tirePaint.marks.at(-1).material, 'use paint tread, not a flat colored line');
    const dry = new GroundLiquids();
    assert.equal(dry.splatter(0, { x: 150, y: 40 }, { x: -1, y: 0 }, 3, 1), false);
    const liquidLayer = Object.assign(Object.create(LiquidLayer.prototype), {
      fields: dry,
      camera: { particleScale: () => 40 },
    });
    liquidLayer.splatter(vehicle, 0, 0, { x: 150, y: 40 }, { x: -1, y: 0 }, 3, 20, 1.5);
    const droplets = vehicle.tirePaint.marks.filter((mark) => mark.droplet);
    assert.ok(droplets.length > 0, 'a dry element produces burnout spray without a puddle');
    assert.ok(droplets.every((mark) => mark.color === 'rgb(128 0 128)' && mark.point.x < 150));
    const saved = vehicle.tirePaint.captureState();
    vehicle.tirePaint.reset();
    vehicle.tirePaint.restoreState(saved);
    assert.deepEqual(
      vehicle.tirePaint.marks.filter((mark) => mark.droplet),
      droplets,
      'spray survives checkpoints',
    );
    purple.css.backgroundColor = 'rgb(0, 200, 100)';
    purple.rect.left = 200;
    scene.measure();
    assert.equal(scene.tirePaintAt([{ x: 50, y: 40 }])[0], null);
    assert.equal(
      scene.tirePaintAt([{ x: 220, y: 40 }])[0].color,
      'rgb(0 200 100)',
      'color and bounds refresh',
    );
    purple.css.backgroundImage = 'linear-gradient(red, blue)';
    assert.equal(elementTirePaint(purple), null);
    purple.css.backgroundImage = 'none';
    purple.css.backgroundColor = 'rgba(0, 0, 0, 0)';
    assert.equal(elementTirePaint(purple), null);
    purple.hints.set('--splatter-background-color', 'rgb(128 0 128)');
    assert.equal(
      elementTirePaint(purple).color,
      'rgb(128 0 128)',
      'Splatter publishes its actual solid paint color',
    );
    purple.css.visibility = 'hidden';
    assert.equal(elementTirePaint(purple), null);
    purple.css.visibility = 'visible';
    scene.autoPaint.geometryRevision++;
    scene.measure();
    assert.equal(scene.tirePaintAt([{ x: 220, y: 40 }])[0].color, 'rgb(128 0 128)');
    assert.deepEqual(
      { ...elementTirePaint(purple), material: undefined },
      { color: 'rgb(128 0 128)', opacity: 1, distanceM: 30, material: undefined },
      'automatic paint uses its own defaults',
    );
    purple.parentElement = new Element();
    purple.parentElement.css.opacity = '0';
    assert.equal(elementTirePaint(purple), null, 'invisible ancestors cannot supply paint');
    purple.parentElement = null;
    candidates = [];
    subscriptions.forEach((listener) => listener());
    scene.scan(2000);
    assert.equal(
      scene.tirePaintAt([{ x: 220, y: 40 }])[0],
      null,
      'removed elements leave the cache',
    );
    assert.equal(
      purple.hints.get('transition'),
      undefined,
      'removing paint restores authored transition styles',
    );
    assert.equal(scene.liquidElements.length, 0);
    scene.destroy();
    console.log(
      'DOM auto paint passed: cached CSS, per-wheel pickup, dynamic backgrounds, tread, dry burnout spray and replay.',
    );
  } finally {
    Object.entries(previous).forEach(([key, value]) => vi.stubGlobal(key, value));
  }
});
