import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('auto paint scope regressions', async () => {
  class Element extends EventTarget {
    constructor(color = 'transparent', width = 100, height = 60) {
      super();
      this.tagName = 'DIV';
      this.children = [];
      this.parentElement = null;
      this.isConnected = true;
      this.attributes = new Map();
      this.classes = new Set();
      this.style = { backgroundColor: color };
      this.css = {
        backgroundColor: color,
        backgroundImage: 'none',
        opacity: '1',
        display: 'block',
        visibility: 'visible',
      };
      this.rect = { left: 0, top: 0, right: width, bottom: height, width, height };
      this.classList = {
        contains: (name) => this.classes.has(name),
        add: (name) => this.classes.add(name),
        remove: (name) => this.classes.delete(name),
      };
    }
    append(child) {
      this.children.push(child);
      child.parentElement = this;
    }
    get firstElementChild() {
      return this.children[0] ?? null;
    }
    get nextElementSibling() {
      const siblings = this.parentElement?.children ?? [];
      return siblings[siblings.indexOf(this) + 1] ?? null;
    }
    contains(target) {
      return this === target || this.children.some((child) => child.contains(target));
    }
    getAttribute(name) {
      return name === 'class' ? [...this.classes].join(' ') : (this.attributes.get(name) ?? null);
    }
    matches(selector) {
      return selector.split(',').some((part) => {
        const match = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
        return (
          !!match &&
          this.attributes.has(match[1]) &&
          (match[2] === undefined || this.attributes.get(match[1]) === match[2])
        );
      });
    }
    closest(selector) {
      return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
    }
    getBoundingClientRect() {
      return this.rect;
    }
  }
  class HtmlElement extends Element {}
  class SvgShape extends Element {
    constructor(width = 100, height = 60) {
      super('transparent', width, height);
      this.tagName = 'rect';
      this.css.fill = 'rgb(225 49 57)';
    }
  }
  class Observer {
    static instances = [];
    constructor(callback) {
      this.callback = callback;
      Observer.instances.push(this);
    }
    observe(root) {
      this.root = root;
    }
    disconnect() {
      this.root = null;
    }
  }
  const html = new HtmlElement(),
    body = new HtmlElement();
  body.tagName = 'BODY';
  html.append(body);
  const scope = new HtmlElement('transparent', 600, 300),
    inside = new HtmlElement('rgb(220 40 40)'),
    outside = new HtmlElement('rgb(40 80 220)');
  body.append(scope);
  body.append(outside);
  scope.append(inside);
  const timers = new Map();
  let timerId = 0;
  const document = Object.assign(new EventTarget(), { body, documentElement: html });
  Object.entries({
    Element,
    HTMLElement: HtmlElement,
    SVGGeometryElement: SvgShape,
    SVGElement: Element,
    MutationObserver: Observer,
    document,
    innerWidth: 1280,
    innerHeight: 720,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    getComputedStyle: (element) => element.css,
    window: Object.assign(new EventTarget(), {
      setTimeout(callback) {
        const id = ++timerId;
        timers.set(id, callback);
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    }),
  }).forEach(([key, value]) => vi.stubGlobal(key, value));
  const flush = () => {
    let limit = 100;
    while (timers.size && limit--) {
      const [id, callback] = timers.entries().next().value;
      timers.delete(id);
      callback();
    }
    assert(limit > 0);
  };
  {
    const { AutoPaint, autoPaintClass } =
      await import('../packages/engine/src/physics/paint/auto-paint.ts');
    let changes = 0;
    const paint = new AutoPaint(() => changes++, undefined, scope);
    flush();
    assert(inside.classList.contains(autoPaintClass));
    assert(
      !outside.classList.contains(autoPaintClass),
      'a scoped scanner never decorates a sibling outside its playground',
    );
    assert.deepEqual(paint.elements, [inside]);
    assert.equal(Observer.instances[0].root, scope, 'observation uses the same authoring root');
    scope.attributes.set('data-jr-auto-paint', 'false');
    Observer.instances[0].callback([
      { type: 'attributes', target: scope, attributeName: 'data-jr-auto-paint' },
    ]);
    flush();
    assert(
      !inside.classList.contains(autoPaintClass),
      'explicit ancestor opt-out removes existing automatic paint',
    );
    scope.attributes.delete('data-jr-auto-paint');
    Observer.instances[0].callback([
      { type: 'attributes', target: scope, attributeName: 'data-jr-auto-paint' },
    ]);
    flush();
    assert(inside.classList.contains(autoPaintClass));
    scope.children = [];
    outside.append(inside);
    Observer.instances[0].callback([
      { type: 'childList', target: scope, addedNodes: [], removedNodes: [inside] },
    ]);
    flush();
    assert(
      !inside.classList.contains(autoPaintClass),
      'moving a previously owned match out of scope restores it immediately',
    );
    assert.equal(paint.elements.length, 0);
    const svg = new Element();
    svg.tagName = 'SVG';
    const shape = new SvgShape();
    const icon = new SvgShape(16, 16);
    svg.append(shape);
    svg.append(icon);
    scope.append(svg);
    Observer.instances[0].callback([
      { type: 'childList', target: scope, addedNodes: [svg], removedNodes: [] },
    ]);
    flush();
    assert(shape.classList.contains(autoPaintClass), 'saturated SVG fills become auto paint');
    assert(!icon.classList.contains(autoPaintClass), 'small icon geometry stays native');
    assert.deepEqual(paint.elements, [shape]);
    window.dispatchEvent(new Event('scroll'));
    assert.equal(timers.size, 0, 'scrolling does not restart paint discovery');
    scope.children = [];
    Observer.instances[0].callback([
      { type: 'childList', target: scope, addedNodes: [], removedNodes: [svg] },
    ]);
    flush();
    assert(!shape.classList.contains(autoPaintClass), 'removed SVG shapes restore their fill');
    assert(changes >= 4);
    paint.dispose();
    assert.equal(timers.size, 0);
    console.log(
      'Automatic paint scope passed: bounded discovery, explicit opt-out, moved-node cleanup and owned-element access.',
    );
  }
});
