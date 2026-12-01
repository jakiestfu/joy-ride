import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('dom authoring regressions', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { createCanvas } = require('@napi-rs/canvas');
  const previous = Object.fromEntries(
    ['document', 'window', 'Element', 'HTMLElement', 'NodeFilter', 'getComputedStyle'].map(
      (key) => [key, globalThis[key]],
    ),
  );
  class Text {
    parentElement = null;
    isConnected = true;
    constructor(data) {
      this.data = data;
    }
    get textContent() {
      return this.data;
    }
    replaceWith(replacement) {
      const parent = this.parentElement;
      parent.children.splice(parent.children.indexOf(this), 1, replacement);
      replacement.parentElement = parent;
      this.parentElement = null;
    }
  }
  class Element {
    style = {};
    dataset = {};
    attributes = new Map();
    children = [];
    parentElement = null;
    isConnected = true;
    rectX = 0;
    rectWidth = 160;
    get childNodes() {
      return this.children;
    }
    get firstChild() {
      return this.children[0];
    }
    get textContent() {
      return this.children.map((child) => child.textContent).join('');
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    hasAttribute(name) {
      return this.attributes.has(name);
    }
    getClientRects() {
      return [this.getBoundingClientRect()];
    }
    getBoundingClientRect() {
      return { left: this.rectX, top: 0, width: this.rectWidth, height: 32 };
    }
    closest(selector) {
      if (selector.includes('[data-jr-text-run]') && this.dataset.jrTextRun !== undefined)
        return this;
      return this.parentElement?.closest(selector) ?? null;
    }
    append(child) {
      this.children.push(child);
      child.parentElement = this;
    }
    replaceWith(replacement) {
      const parent = this.parentElement;
      parent.children.splice(parent.children.indexOf(this), 1, replacement);
      replacement.parentElement = parent;
      this.parentElement = null;
      this.isConnected = false;
    }
  }
  const title = new Element();
  let rangeMeasurements = 0;
  let fontMeasurements = 0;
  let bitmapAllocations = 0;
  let bitmapWrites = 0;
  let collectionReads = 0;
  const contexts = new WeakSet();
  let font = '16px sans-serif';
  const fontListeners = new Map();
  const original = new Text('Make a mess.');
  title.append(original);
  title.attributes.set('aria-label', 'Original title');
  Object.entries({
    Element,
    HTMLElement: Element,
    NodeFilter: { SHOW_TEXT: 4 },
    window: { scrollX: 0, scrollY: 0 },
    getComputedStyle: (element) => ({
      font,
      fontSize: '16px',
      color: '#111111',
      letterSpacing: 'normal',
      transform: element.style.transform ?? 'none',
    }),
    document: {
      body: title,
      fonts: {
        status: 'loaded',
        addEventListener(name, listener) {
          const listeners = fontListeners.get(name) ?? new Set();
          listeners.add(listener);
          fontListeners.set(name, listeners);
        },
        removeEventListener(name, listener) {
          fontListeners.get(name)?.delete(listener);
        },
      },
      createElement(tag) {
        if (tag !== 'canvas') return new Element();
        bitmapAllocations++;
        const canvas = createCanvas(1, 1),
          getContext = canvas.getContext.bind(canvas);
        canvas.getContext = (...args) => {
          const context = getContext(...args);
          if (context && !contexts.has(context)) {
            contexts.add(context);
            const measureText = context.measureText.bind(context),
              drawImage = context.drawImage.bind(context),
              fillText = context.fillText.bind(context);
            context.measureText = (...args) => {
              fontMeasurements++;
              return measureText(...args);
            };
            context.drawImage = (...args) => {
              bitmapWrites++;
              return drawImage(...args);
            };
            context.fillText = (...args) => {
              bitmapWrites++;
              fillText(...args);
              // This test checks the artwork pipeline, not the runner's font installation.
              // Leave deterministic ink when native Canvas has no usable system font.
              context.fillRect(args[1], args[2] - 8, 4, 8);
            };
          }
          return context;
        };
        return canvas;
      },
      createTreeWalker(root) {
        const texts = [];
        const walk = (node) => {
          if (node instanceof Text) texts.push(node);
          else node.children.forEach(walk);
        };
        walk(root);
        let index = -1;
        return {
          currentNode: null,
          nextNode() {
            this.currentNode = texts[++index];
            return !!this.currentNode;
          },
        };
      },
      createRange: () => ({
        index: 0,
        setStart(_node, index) {
          this.index = index;
        },
        setEnd() {},
        detach() {},
        getBoundingClientRect() {
          rangeMeasurements++;
          return { left: title.rectX + this.index * 8, top: 0, width: 8, height: 32 };
        },
      }),
    },
  }).forEach(([key, value]) => vi.stubGlobal(key, value));
  try {
    const { DomCollisions } = await import('../packages/engine/src/physics/dom-collisions.ts');
    let objects = [{ id: 'title', target: title, spec: { breakable: true, burnable: true } }];
    const listeners = new Set();
    const scene = new DomCollisions();
    scene.setPlayground({
      get objects() {
        collectionReads++;
        return objects;
      },
      get(target) {
        return objects.find((object) => object.target === target);
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    scene.wrapText();
    const wrapper = title.children[0];
    assert.notEqual(wrapper, original);
    assert.equal(wrapper.children[0], original, 'decoration preserves the original text node');
    assert.equal(title.textContent, 'Make a mess.');
    assert.equal(title.getAttribute('aria-label'), 'Original title');
    assert.equal(
      wrapper.style.visibility,
      undefined,
      'source text is never removed from accessibility through visibility:hidden',
    );
    assert.notEqual(wrapper.getAttribute('aria-hidden'), 'true');
    assert.equal(wrapper.style.color, undefined, 'pristine text keeps native browser typography');
    scene.wrapText();
    assert.equal(scene.runs.length, 1, 'repeated discovery does not nest wrappers');
    const selection = scene.selected('artwork'),
      reads = collectionReads;
    for (let i = 0; i < 1000; i++) {
      scene.specFor(title);
      scene.selected('artwork');
    }
    assert.equal(collectionReads, reads, 'cached capability lookups do not reread the registry');
    assert.equal(
      scene.selected('artwork'),
      selection,
      'stable lookups do not rebuild capability selections',
    );
    const lookupMetrics = {
      lookups: 2000,
      registryCollectionReads: collectionReads - reads,
      selectionCacheRebuilds: Number(scene.selected('artwork') !== selection),
    };
    scene.measure();
    const initialMeasurements = rangeMeasurements;
    const initialFonts = fontMeasurements,
      initialBitmaps = bitmapAllocations,
      initialWrites = bitmapWrites;
    assert(initialMeasurements > 0);
    scene.measure();
    assert.equal(
      rangeMeasurements,
      initialMeasurements,
      'unchanged simple text layout reuses measured glyph ranges',
    );
    assert.equal(fontMeasurements, initialFonts, 'stable geometry does not remeasure fonts');
    assert.equal(
      bitmapAllocations,
      initialBitmaps,
      'stable geometry does not allocate glyph bitmaps',
    );
    assert.equal(bitmapWrites, initialWrites, 'stable geometry does not rewrite glyph bitmaps');
    const steadyMetrics = {
      rangeReads: rangeMeasurements - initialMeasurements,
      fontMeasureCalls: fontMeasurements - initialFonts,
      bitmapAllocations: bitmapAllocations - initialBitmaps,
      bitmapWrites: bitmapWrites - initialWrites,
    };
    let spriteDraws = 0;
    const drawing = {
      globalAlpha: 1,
      save() {},
      restore() {},
      drawImage() {
        spriteDraws++;
      },
    };
    scene.draw(drawing, { x: 0, y: 0 }, { width: 1280, height: 720 });
    assert.equal(
      spriteDraws,
      0,
      'pristine artwork is not redrawn with different font rasterization',
    );
    assert.equal(wrapper.style.color, undefined, 'pristine artwork stays visible as native text');
    const damagedPiece = scene.runs[0].glyphs[0].fragments[0];
    damagedPiece.damage = 0.1;
    scene.draw(drawing, { x: 0, y: 0 }, { width: 1280, height: 720 });
    const visibleDraws = spriteDraws;
    assert(visibleDraws > 0, 'damaged artwork switches to its prepared canvas fragments');
    assert.equal(wrapper.style.color, 'transparent', 'damaged text is not drawn twice');
    damagedPiece.damage = 0;
    scene.draw(drawing, { x: 0, y: 0 }, { width: 1280, height: 720 });
    assert.equal(wrapper.style.color, '', 'restored artwork returns to native typography');
    spriteDraws = 0;
    scene.draw(drawing, { x: 10000, y: 10000 }, { width: 1280, height: 720 });
    assert.equal(spriteDraws, 0, 'offscreen attached artwork has zero sprite draws');
    assert.equal(bitmapAllocations, initialBitmaps, 'presentation reuses prepared artwork');
    const renderMetrics = {
      visibleSpriteDraws: visibleDraws,
      offscreenSpriteDraws: spriteDraws,
      rasterRebuilds: bitmapAllocations - initialBitmaps,
    };
    const initialX = scene.runs[0].glyphs[0].base.x;
    title.rectX = 40;
    scene.measure();
    assert.equal(
      rangeMeasurements,
      initialMeasurements,
      'a translated source reuses relative glyph geometry',
    );
    assert.equal(
      scene.runs[0].glyphs[0].base.x,
      initialX + 40,
      'translation still updates collision positions',
    );
    title.rectWidth = 200;
    scene.measure();
    assert(rangeMeasurements > initialMeasurements, 'a resized source remeasures wrapping/layout');
    const resizedMeasurements = rangeMeasurements;
    font = '20px sans-serif';
    scene.measure();
    assert(
      rangeMeasurements > resizedMeasurements,
      'typography changes invalidate cached glyph geometry',
    );
    const loadedMeasurements = rangeMeasurements;
    for (const listener of fontListeners.get('loadingdone')) listener();
    scene.measure();
    assert(
      rangeMeasurements > loadedMeasurements,
      'font completion invalidates geometry even when computed font and loaded status are unchanged',
    );
    const ancestor = new Element();
    title.parentElement = ancestor;
    scene.measure();
    const transformedMeasurements = rangeMeasurements;
    ancestor.style.transform = 'matrix(-1,0,0,-1,0,0)';
    scene.measure();
    assert(
      rangeMeasurements > transformedMeasurements,
      'ancestor transforms invalidate glyph positions even if parent bounds are unchanged',
    );
    objects = [{ ...objects[0], spec: { breakable: true, burnable: false } }];
    listeners.forEach((listener) => listener());
    scene.measure();
    assert(
      scene.runs[0].glyphs.every((glyph) => glyph.burnable === false),
      'capability changes apply even after geometry has been cached',
    );
    const readout = new Element();
    const readoutText = new Text('40');
    readout.append(readoutText);
    title.append(readout);
    objects.push({ id: 'speed', target: readout, spec: { hud: { field: 'speed' } } });
    scene.wrapText();
    assert.equal(
      readout.children[0],
      readoutText,
      'an artwork ancestor cannot wrap the children owned by a nested HUD',
    );
    assert.equal(readoutText.parentElement, readout);
    assert.equal(scene.runs.length, 1, 'HUD text never becomes another destruction run');
    objects = [];
    listeners.forEach((listener) => listener());
    scene.scan(1000);
    assert.equal(
      title.children[0],
      original,
      'removing the resolved capability restores the original node',
    );
    assert.equal(original.parentElement, title);
    assert.equal(scene.runs.length, 0);
    scene.destroy();
    // A non-breakable pushable still reacts to a bumper. Resolve the capability
    // through discovery and layout before invoking the real collision pipeline.
    const { Simulation } = await import('../packages/engine/src/vehicle/simulation.ts');
    const pushScene = new DomCollisions();
    let pushObjects = [{ id: 'move-it', target: title, spec: { pushable: true } }];
    const pushListeners = new Set();
    pushScene.setPlayground({
      get objects() {
        return pushObjects;
      },
      get(target) {
        return pushObjects.find((o) => o.target === target);
      },
      subscribe(listener) {
        pushListeners.add(listener);
        return () => pushListeners.delete(listener);
      },
    });
    original.data = 'MOVE IT';
    ancestor.style.transform = 'none';
    font = '40px sans-serif';
    pushScene.wrapText();
    pushScene.measure();
    const letter = pushScene.runs[0].glyphs[0];
    assert.equal(pushScene.runs[0].kind, 'pushable');
    assert.equal(letter.breakable, false, 'resolved pushable text is correctly non-breakable');
    const sim = new Simulation();
    sim.body.velocity = { x: 4, y: 0 };
    const collisionRenderer = {
      documentScale: () => 20,
      documentPoint: () => ({
        x: letter.ink.x + letter.ink.width / 2,
        y: letter.ink.y + letter.ink.height / 2,
      }),
      carVisualOffset: () => ({ x: 0, y: 0 }),
    };
    pushScene.vehicleMask = () => ({
      lengthM: 4.5,
      widthM: 2,
      alpha: { columns: 1, rows: 1, solid: Uint8Array.of(1) },
    });
    const beforePush = { ...letter.offset };
    pushScene.stepVehicle(sim, collisionRenderer);
    assert.equal(letter.detached, true, 'car impact pushes text even though it cannot break');
    assert(letter.velocity.x > 0, 'bumper transfers forward momentum to pushable text');
    pushScene.endStep(1 / 60);
    assert(letter.offset.x > beforePush.x + 2, 'pushed letter continues moving after collision');
    pushObjects = [{ ...pushObjects[0], spec: { pushable: true, enabled: false } }];
    pushListeners.forEach((listener) => listener());
    pushScene.scan(2000);
    assert.equal(pushScene.runs.length, 0, 'disabling a pushable removes its collision glyphs');
    pushScene.destroy();
    original.data = 'Make a mess.';
    assert(
      [...fontListeners.values()].every((listeners) => listeners.size === 0),
      'font observers have the same owned lifetime as artwork',
    );
    console.log(
      'DOM authoring passed: native pristine text, damage-only canvas replacement, idempotent discovery, and marker removal restoration.',
    );
    console.log(
      JSON.stringify({
        operationCounters: {
          stableCapabilityCache: lookupMetrics,
          stableGeometryCache: steadyMetrics,
          rendering: renderMetrics,
          invalidatedSpecCacheRebuilds: 1,
        },
      }),
    );
  } finally {
    Object.entries(previous).forEach(([key, value]) => vi.stubGlobal(key, value));
  }
});
