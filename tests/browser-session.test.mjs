import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('browser session regressions', async () => {
  // Exercise real session/world/registry construction. Only browser-owned DOM, image and
  // canvas ports are supplied here; no React renderer, fake session or GPU is involved.
  const install = (name, value) => vi.stubGlobal(name, value);
  const frames = new Map();
  let frameId = 0;
  const observers = new Set();
  const canvases = new Set();
  const originalConsoleError = console.error;
  const fallbackMessages = [];
  console.error = (...args) => fallbackMessages.push(args);
  class HostTarget extends EventTarget {
    listeners = new Map();
    addEventListener(type, listener, options) {
      super.addEventListener(type, listener, options);
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(listener);
    }
    removeEventListener(type, listener, options) {
      super.removeEventListener(type, listener, options);
      this.listeners.get(type)?.delete(listener);
    }
    get listenerCount() {
      return [...this.listeners.values()].reduce((count, values) => count + values.size, 0);
    }
  }
  class HostElement extends HostTarget {
    style = {
      cursor: '',
      scale: '',
      transformOrigin: '',
      getPropertyValue: () => '',
      getPropertyPriority: () => '',
      setProperty() {},
      removeProperty() {},
    };
    dataset = {};
    children = [];
    parentElement = null;
    textContent = '';
    attributes = [];
    isConnected = true;
    clientWidth = 640;
    clientHeight = 400;
    scrollWidth = 640;
    scrollHeight = 400;
    constructor(tagName = 'div') {
      super();
      this.tagName = tagName.toUpperCase();
    }
    append(...children) {
      for (const child of children) {
        child.remove();
        child.parentElement = this;
        child.isConnected = true;
        this.children.push(child);
      }
    }
    remove() {
      if (this.parentElement)
        this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
      this.parentElement = null;
      this.isConnected = false;
    }
    querySelectorAll() {
      return [];
    }
    querySelector() {
      return null;
    }
    matches(selector) {
      return selector === ':focus' && document.activeElement === this;
    }
    closest() {
      return null;
    }
    contains(target) {
      return target === this;
    }
    getBoundingClientRect() {
      return { x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 400, width: 640, height: 400 };
    }
    getClientRects() {
      return [this.getBoundingClientRect()];
    }
    getRootNode() {
      return document;
    }
    getAttribute(name) {
      return name === 'data-jr-focus-scope' ? (this.dataset.jrFocusScope ?? null) : null;
    }
    setAttribute() {}
    removeAttribute() {}
    focusCalls = 0;
    focus() {
      this.focusCalls++;
      if (document.activeElement === this) return;
      document.activeElement?.dispatchEvent(
        Object.assign(new Event('blur'), { relatedTarget: this }),
      );
      document.activeElement = this;
      this.dispatchEvent(new Event('focus'));
      const focus = new Event('focusin');
      focus.composedPath = () => [this, document, window];
      document.dispatchEvent(focus);
    }
    releasePointerCapture() {}
  }
  class HostCanvas extends HostElement {
    width = 640;
    height = 400;
    constructor() {
      super('canvas');
      canvases.add(this);
      this.context = { canvas: this, setTransform() {}, clearRect() {} };
    }
    getContext(kind) {
      return kind === '2d' ? this.context : null;
    }
  }
  class HostDocument extends HostTarget {
    head = new HostElement('head');
    body = new HostElement('body');
    documentElement = new HostElement('html');
    fonts = Object.assign(new HostTarget(), { status: 'loaded' });
    hidden = false;
    activeElement = null;
    querySelectorAll() {
      return [];
    }
    querySelector() {
      return null;
    }
    createElement(tag) {
      return tag === 'canvas' ? new HostCanvas() : new HostElement(tag);
    }
  }
  class HostObserver {
    observe() {
      observers.add(this);
    }
    disconnect() {
      observers.delete(this);
    }
  }
  const document = new HostDocument();
  const hostStyle = new HostElement('style');
  hostStyle.textContent = '.host-owned {}';
  document.head.append(hostStyle);
  const browserStyles = () =>
    document.head.children.filter((child) => 'jrBrowserStyles' in child.dataset);
  const window = Object.assign(new HostTarget(), {
    innerWidth: 640,
    innerHeight: 400,
    scrollX: 0,
    scrollY: 0,
    devicePixelRatio: 1,
    location: { search: '' },
    localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    scrollTo() {},
    scrollBy() {},
    setTimeout,
    clearTimeout,
  });
  install('window', window);
  install('document', document);
  install('Element', HostElement);
  install('HTMLElement', HostElement);
  install('HTMLCanvasElement', HostCanvas);
  install('SVGSVGElement', class extends HostElement {});
  install(
    'Image',
    class {
      complete = false;
      naturalWidth = 0;
      naturalHeight = 0;
    },
  );
  install('MutationObserver', HostObserver);
  install('ResizeObserver', HostObserver);
  install('requestAnimationFrame', (callback) => {
    const id = ++frameId;
    frames.set(id, callback);
    return id;
  });
  install('cancelAnimationFrame', (id) => frames.delete(id));
  install('getComputedStyle', () => ({ position: 'static', backgroundColor: 'rgba(0,0,0,0)' }));
  try {
    const [{ BrowserSession }, { EngineAudio }, { vehiclePresets }] = await Promise.all([
      import('../packages/browser/src/session/browser-session.ts'),
      import('../packages/engine/src/audio/engine-audio.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const sounds = new Map();
    const originalStart = EngineAudio.prototype.start;
    const originalStop = EngineAudio.prototype.stop;
    EngineAudio.prototype.start = function () {
      const counts = sounds.get(this) ?? { starts: 0, stops: 0 };
      counts.starts++;
      sounds.set(this, counts);
      return Promise.resolve();
    };
    EngineAudio.prototype.stop = function () {
      const counts = sounds.get(this) ?? { starts: 0, stops: 0 };
      counts.stops++;
      sounds.set(this, counts);
    };
    const sessions = [];
    const createSession = (...args) => {
      const session = new BrowserSession(...args);
      sessions.push(session);
      return session;
    };
    try {
      const entering = createSession(new HostCanvas(), {
        initialArrivalPending: true,
        audioEnabled: false,
      });
      assert.equal(
        entering.simulation.paused,
        true,
        'arrival starts paused before the first frame',
      );
      assert.equal(
        entering.renderer.primaryVehicleOpacity,
        0,
        'arrival starts hidden before the first frame',
      );
      entering.dispose();

      const focusCanvas = new HostCanvas();
      focusCanvas.dataset.jrFocusScope = 'first-ride';
      const focusChanges = [];
      const focusedSession = createSession(focusCanvas, {
        overlay: true,
        requireFocus: true,
        autoFocus: true,
        audioEnabled: true,
        onFocusChange: (focused) => focusChanges.push(focused),
      });
      const focusSound = focusedSession.sound;
      assert.equal(document.activeElement, focusCanvas, 'autofocus targets the driving canvas');
      assert.deepEqual(focusChanges, [true]);
      assert.equal(sounds.get(focusSound)?.starts ?? 0, 0, 'focus alone never starts sound');
      const key = (target, code = 'ArrowUp', extra = {}) => {
        const event = new Event('keydown', { cancelable: true });
        Object.defineProperties(event, {
          code: { value: code },
          ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [key, { value }])),
          composedPath: { value: () => [target, window] },
        });
        window.dispatchEvent(event);
        return event;
      };
      assert.equal(key(focusCanvas).defaultPrevented, true, 'focused canvas accepts driving');
      const ownedControl = new HostElement('button');
      ownedControl.dataset.jrFocusScope = 'first-ride';
      ownedControl.focus();
      assert.deepEqual(
        focusChanges,
        [true],
        'moving to a related control retains experience focus',
      );
      assert.equal(
        key(ownedControl).defaultPrevented,
        true,
        'related controls retain driving ownership',
      );
      const otherRide = new HostElement('button');
      otherRide.dataset.jrFocusScope = 'another-ride';
      otherRide.focus();
      assert.equal(
        key(otherRide).defaultPrevented,
        false,
        'another experience does not share focus',
      );
      new HostElement('button').focus();
      assert.equal(key(document.activeElement).defaultPrevented, false, 'host keys remain native');
      assert.deepEqual(focusChanges, [true, false]);
      let resets = 0,
        exits = 0;
      const reset = focusedSession.handle.getPlayground().reset;
      focusedSession.handle.getPlayground().reset = () => resets++;
      focusedSession.update({ onExit: () => exits++, paused: true });
      assert.equal(key(document.activeElement, 'KeyC').defaultPrevented, true);
      assert.equal(resets, 1, 'unfocused C clears even while paused');
      assert.equal(key(document.activeElement, 'Escape').defaultPrevented, true);
      assert.equal(exits, 1, 'unfocused Escape can quit');
      assert.equal(key(document.activeElement, 'KeyC', { ctrlKey: true }).defaultPrevented, false);
      assert.equal(resets, 1, 'copy shortcuts remain native');
      focusedSession.handle.getPlayground().reset = reset;
      focusedSession.update({ paused: false });
      focusedSession.update({ autoFocus: true, quality: 'low' });
      assert.equal(focusCanvas.focusCalls, 1, 'updates do not reclaim focus');
      const startsBeforeFocus = sounds.get(focusSound)?.starts ?? 0;
      focusedSession.handle.focus();
      assert.equal(
        sounds.get(focusSound)?.starts ?? 0,
        startsBeforeFocus,
        'refocusing adds no audio start',
      );
      assert.deepEqual(focusChanges, [true, false, true]);
      focusedSession.dispose();
      assert.equal(window.listeners.get('keydown')?.size, 0);

      let audioInteractions = 0;
      const owned = createSession(new HostCanvas(), {
        paused: true,
        audioEnabled: true,
        onAudioInteraction: () => audioInteractions++,
      });
      const initialSound = owned.sound;
      assert(initialSound instanceof EngineAudio);
      owned.update({ audioEnabled: false });
      const replacementSound = owned.sound;
      assert.notEqual(
        replacementSound,
        initialSound,
        'disabling owned audio replaces the stopped engine',
      );
      assert.equal(sounds.get(initialSound).stops, 1);
      owned.update({ audioEnabled: true });
      assert.equal(sounds.get(replacementSound).starts, 1, 'reenabling starts the current engine');
      owned.dispose();
      owned.dispose();
      owned.touchChange({ throttle: 1, steer: 0, action: false, boost: false });
      owned.handle.startAudio();
      assert.equal(audioInteractions, 0, 'touch input after disposal never calls the host');
      assert.equal(
        sounds.get(replacementSound).starts,
        1,
        'touch input after disposal never restarts disposed audio',
      );
      assert.equal(
        sounds.get(initialSound).stops,
        1,
        'the original engine is not stopped a second time',
      );
      assert.equal(
        sounds.get(replacementSound).stops,
        1,
        'disposal stops the recreated engine, not a stale captured engine',
      );
      const borrowedSound = new EngineAudio(vehiclePresets.porsche911997);
      const borrowed = createSession(new HostCanvas(), {
        paused: true,
        audioEngine: borrowedSound,
        audioEnabled: true,
      });
      borrowed.update({ audioEnabled: false });
      assert.equal(borrowed.sound, borrowedSound, 'borrowed engine identity stays with its host');
      borrowed.dispose();
      assert.equal(
        sounds.get(borrowedSound)?.stops ?? 0,
        0,
        'disposing a session never stops its borrowed engine',
      );
      let readyCalls = 0;
      let returned = false;
      const readyObservations = [];
      const ready = createSession(new HostCanvas(), {
        overlay: true,
        paused: true,
        audioEnabled: false,
        onReady(world, registry) {
          readyCalls++;
          readyObservations.push({
            returned,
            worldMatches: ready.handle.getPlayground().world === world,
            registryMatches: ready.handle.getPlayground().registry === registry,
            vehicleAvailable: !!ready.handle.getVehicle(),
          });
        },
      });
      assert.equal(
        browserStyles().length,
        1,
        'one overlay session acquires exactly one owned stylesheet',
      );
      const activeStyle = browserStyles()[0];
      assert(
        activeStyle.textContent.includes('data-jr-virtual-camera') &&
          activeStyle.textContent.includes('--joy-ride-scene-x'),
        'the browser owns virtual-camera presentation rules',
      );
      assert(
        activeStyle.textContent.includes('data-jr-trigger-reveal') &&
          activeStyle.textContent.includes('data-jr-trigger-departed'),
        'the browser owns parking/reveal appearance without React',
      );
      returned = true;
      assert.equal(readyCalls, 0, 'readiness is queued rather than invoked inside the constructor');
      await Promise.resolve();
      assert.equal(readyCalls, 1);
      assert.deepEqual(
        readyObservations,
        [{ returned: true, worldMatches: true, registryMatches: true, vehicleAvailable: true }],
        'the fully constructed session handle is usable inside queued readiness',
      );
      ready.update({ vehicleDestructible: false, toolsEnabled: false });
      assert.equal(ready.world.vehicleDestructible, false, 'SFW updates reach the running world');
      assert.equal(ready.world.toolsEnabled, false, 'SFW disables the actual numbered tool policy');
      ready.update({ vehicleDestructible: undefined, toolsEnabled: undefined });
      assert.equal(
        ready.world.vehicleDestructible,
        true,
        'removing SFW restores un-authored defaults',
      );
      ready.update({ vehicleDestructible: false });
      ready.update({ toolsEnabled: true });
      assert.equal(
        ready.world.vehicleDestructible,
        false,
        'explicit authored choices survive later policy updates',
      );
      let policyWrites = 0;
      const setToolsEnabled = ready.world.setToolsEnabled;
      ready.world.setToolsEnabled = function (...tools) {
        policyWrites++;
        return setToolsEnabled.apply(this, tools);
      };
      ready.update({ showHealthBars: false });
      assert.equal(policyWrites, 0, 'unrelated live updates do not rewrite the tool policy');
      const optionsBefore = ready.options,
        authoredBefore = ready.authoredOptions,
        volumeBefore = ready.sound.masterVolume;
      const fixedChanges = {
        overlay: false,
        playground: {},
        definitions: {},
        audioEngine: borrowedSound,
        initialMode: 'ship',
        initialAngle: optionsBefore.initialAngle + 1,
        spawnTarget: { current: null },
        initialPuddles: [],
        initialGroundMarks: [],
      };
      for (const [field, value] of Object.entries(fixedChanges)) {
        assert.throws(
          () => ready.update({ [field]: value, masterVolume: 0.8 }),
          new RegExp(`${field} is fixed at mount`),
        );
        assert.equal(ready.options, optionsBefore, `${field} rejection preserves resolved options`);
        assert.equal(
          ready.authoredOptions,
          authoredBefore,
          `${field} rejection preserves authored options`,
        );
        assert.equal(
          ready.sound.masterVolume,
          volumeBefore,
          `${field} rejection never mutates engine services`,
        );
      }
      ready.handle.setSlowMo(true, { speedFactor: 0.25, rampMs: 0, zoomFactor: 1.2 });
      assert.equal(ready.world.slowMo.active, true, 'public handle enters slow-mo');
      assert.equal(ready.world.slowMo.speedFactor, 0.25, 'public configuration reaches world');
      ready.handle.setSlowMo(false);
      assert.equal(ready.world.slowMo.speedFactor, 1, 'public handle exits slow-mo');
      ready.update({ paused: false });
      ready.renderer.vehicleImageLoadState = () => 'ready';
      const arrival = ready.handle.enterAt({
        target: { xPx: 400, yPx: 200 },
        approach: {
          angleRad: 0,
          distancePx: 180,
          fadeFraction: 0.5,
        },
      });
      assert.equal(ready.world.renderer.primaryVehicleOpacity, 0);
      assert.equal(ready.world.renderer.skidTracks.captureState().revealAlpha, 0);
      ready.touchChange({ throttle: 1, steer: 0, action: false, boost: false });
      ready.controller.selectInput(1 / 60, false);
      assert.equal(await arrival, 'interrupted', 'driver input cancels an active arrival');
      assert.equal(ready.world.renderer.primaryVehicleOpacity, 1);
      assert.equal(ready.world.renderer.skidTracks.captureState().revealAlpha, 1);
      ready.touchChange({ throttle: 0, steer: 0, action: false, boost: false });
      vi.useFakeTimers();
      try {
        let imageState = 'loading';
        ready.renderer.vehicleImageLoadState = () => imageState;
        const beforeImage = { ...ready.simulation.body.position };
        const waitingImage = ready.handle.enterAt({ target: { xPx: 400, yPx: 200 } });
        await vi.advanceTimersByTimeAsync(48);
        assert.deepEqual(
          ready.simulation.body.position,
          beforeImage,
          'the entrance waits for artwork',
        );
        assert.equal(ready.world.renderer.primaryVehicleOpacity, 0);
        ready.touchChange({ throttle: 1, steer: 0, action: false, boost: false });
        ready.controller.selectInput(1 / 60, false);
        assert.equal(await waitingImage, 'interrupted');
        assert.equal(
          ready.world.renderer.primaryVehicleOpacity,
          1,
          'canceling an artwork wait releases the arrival fade',
        );
        ready.touchChange({ throttle: 0, steer: 0, action: false, boost: false });
        imageState = 'failed';
        assert.equal(await ready.handle.enterAt({ target: { xPx: 400, yPx: 200 } }), 'unavailable');
        imageState = 'ready';
        const delayedOptions = {
          target: { xPx: 400, yPx: 200 },
          approach: { angleRad: 0, distancePx: 180, fadeFraction: 0.5 },
          delayMs: 1000,
        };
        assert.equal(await ready.handle.enterAt({ ...delayedOptions, delayMs: -1 }), 'unavailable');
        const originalQuerySelector = document.querySelector;
        document.querySelector = () => {
          throw new DOMException('Invalid selector', 'SyntaxError');
        };
        try {
          const malformed = ready.handle.enterAt({ target: '[', delayMs: 1000 });
          await vi.advanceTimersByTimeAsync(1000);
          assert.equal(await malformed, 'unavailable', 'a malformed delayed selector settles');
        } finally {
          document.querySelector = originalQuerySelector;
        }
        const delayed = ready.handle.enterAt(delayedOptions);
        assert.equal(ready.world.renderer.primaryVehicleOpacity, 1);
        await vi.advanceTimersByTimeAsync(999);
        assert.equal(ready.world.renderer.primaryVehicleOpacity, 1);
        await vi.advanceTimersByTimeAsync(1);
        assert.equal(ready.world.renderer.primaryVehicleOpacity, 0);
        ready.touchChange({ throttle: 1, steer: 0, action: false, boost: false });
        ready.controller.selectInput(1 / 60, false);
        assert.equal(await delayed, 'interrupted');
        ready.touchChange({ throttle: 0, steer: 0, action: false, boost: false });
        const cancelled = ready.handle.enterAt(delayedOptions);
        ready.touchChange({ throttle: 1, steer: 0, action: false, boost: false });
        ready.controller.selectInput(1 / 60, false);
        assert.equal(await cancelled, 'interrupted', 'driver input cancels a pending arrival');
        ready.touchChange({ throttle: 0, steer: 0, action: false, boost: false });
        const disposed = ready.handle.enterAt(delayedOptions);
        ready.dispose();
        assert.equal(await disposed, 'interrupted', 'disposing cancels the delay');
      } finally {
        vi.useRealTimers();
      }
      assert.equal(browserStyles().length, 0, 'successful disposal releases owned browser styles');
      assert.deepEqual(document.head.children, [hostStyle], 'host-owned styles are retained');
      const early = createSession(new HostCanvas(), {
        overlay: true,
        paused: true,
        audioEnabled: false,
        onReady() {
          readyCalls++;
        },
      });
      assert.equal(browserStyles().length, 1, 'an initializing overlay owns its stylesheet');
      early.dispose();
      assert.equal(
        browserStyles().length,
        0,
        'early disposal removes styles before queued readiness',
      );
      await Promise.resolve();
      assert.equal(readyCalls, 1, 'disposing before readiness suppresses the queued host callback');
      const failedCanvas = new HostCanvas();
      failedCanvas.getContext = () => {
        assert.equal(
          browserStyles().length,
          1,
          'styles are acquired before renderer initialization',
        );
        return null;
      };
      assert.throws(
        () => new BrowserSession(failedCanvas, { overlay: true, audioEnabled: false }),
        /requires a 2D canvas context/,
      );
      assert.equal(
        browserStyles().length,
        0,
        'failed initialization rolls back owned browser styles',
      );
      assert.deepEqual(
        document.head.children,
        [hostStyle],
        'failed initialization preserves host-owned styles',
      );
      const diagnostics = [];
      const guarded = createSession(
        new HostCanvas(),
        {
          overlay: true,
          paused: true,
          audioEnabled: false,
          onReady() {
            throw new Error('ready host failed');
          },
          onStateChange() {
            throw new Error('state host failed');
          },
        },
        {
          cameraFrame() {
            throw new Error('camera host failed');
          },
          toolbar() {
            throw new Error('toolbar host failed');
          },
        },
      );
      guarded.handle
        .getPlayground()
        .registry.onDiagnostic((diagnostic) => diagnostics.push(diagnostic.message));
      let renders = 0;
      guarded.renderer.render = () => renders++;
      await Promise.resolve();
      assert(
        diagnostics.includes('ready host failed'),
        'readiness callback failures have a diagnostic boundary',
      );
      function frame(time) {
        const scheduled = [...frames];
        assert.equal(scheduled.length, 1, 'one active session owns one clock');
        const [id, callback] = scheduled[0];
        frames.delete(id);
        callback(time);
      }
      window.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 10, clientY: 10 }));
      frame(1000);
      frame(1016);
      assert.equal(renders, 2, 'each scheduled frame still renders once');
      for (const message of ['camera host failed', 'state host failed', 'toolbar host failed'])
        assert(diagnostics.includes(message), `report ${message}`);
      assert.equal(frames.size, 1, 'the clock keeps scheduling after host callback failures');
      guarded.dispose();
      assert.equal(browserStyles().length, 0, 'all overlay styles are released');
      assert.deepEqual(
        document.head.children,
        [hostStyle],
        'cleanup never removes host-owned styles',
      );
      assert.equal(frames.size, 0, 'all session clocks are canceled');
      assert.equal(observers.size, 0, 'all DOM/resize observers are released');
      assert(
        [...canvases].every((canvas) => canvas.listenerCount === 0),
        'canvas input listeners are released',
      );
      assert.equal(
        window.listenerCount + document.listenerCount + document.fonts.listenerCount,
        0,
        'browser and font listeners are released',
      );
      assert(
        fallbackMessages.length >= 5,
        'CPU-only canvas harness exercises the unsupported-WebGL fallback',
      );
      assert(
        fallbackMessages.every(([message]) => message === 'Joy Ride smoke requires WebGL2'),
        'no unexpected engine failures are hidden by the graphics fallback',
      );
      console.log(
        'Browser sessions passed: real construction, live SFW/raw precedence, transactional mount-only rejection, owned/recreated/borrowed audio, queued readiness/early disposal, host failure isolation, disposed input guards and exact style/clock/observer/listener cleanup.',
      );
    } finally {
      for (const session of sessions) session.dispose();
      EngineAudio.prototype.start = originalStart;
      EngineAudio.prototype.stop = originalStop;
    }
  } finally {
    console.error = originalConsoleError;
  }
});
