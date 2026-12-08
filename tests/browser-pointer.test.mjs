import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('browser pointer regressions', async () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    Element: globalThis.Element,
  };
  try {
    const [{ createBrowserPointer }, { BrowserResources }, { Simulation }, { VehiclePainter }] =
      await Promise.all([
        import('../packages/browser/src/browser-pointer.ts'),
        import('../packages/browser/src/browser-runtime.ts'),
        import('../packages/engine/src/vehicle/simulation.ts'),
        import('../packages/engine/src/rendering/vehicle/vehicle-painter.ts'),
      ]);
    class Target {
      listeners = new Map();
      style = { cursor: 'crosshair' };
      dataset = {};
      captures = new Set();
      inert = true;
      addEventListener(type, listener) {
        const list = this.listeners.get(type) ?? new Set();
        list.add(listener);
        this.listeners.set(type, list);
      }
      removeEventListener(type, listener) {
        this.listeners.get(type)?.delete(listener);
      }
      emit(type, event) {
        for (const listener of this.listeners.get(type) ?? []) {
          listener(event);
          if (event.stopped) break;
        }
      }
      closest() {
        return null;
      }
      focus() {}
      setPointerCapture(id) {
        this.captures.add(id);
      }
      releasePointerCapture(id) {
        this.captures.delete(id);
      }
      getBoundingClientRect() {
        return { left: 0, top: 0, right: 80, bottom: 28, width: 80, height: 28 };
      }
    }
    vi.stubGlobal('Element', Target);
    const win = new Target(),
      root = new Target(),
      canvas = new Target(),
      target = new Target(),
      toolbar = new Target();
    const timers = new Map();
    let nextTimer = 0;
    Object.assign(win, {
      innerWidth: 900,
      innerHeight: 600,
      setTimeout(callback) {
        timers.set(++nextTimer, callback);
        return nextTimer;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    });
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', { documentElement: root, querySelector: () => null });
    const sim = new Simulation();
    sim.setMode('car');
    sim.body.position = { x: 100, y: 100 };
    const vehicle = { id: 'player', sim };
    let collisionSteps = 0,
      started = 0,
      clicks = 0,
      activities = 0;
    let marker = null,
      reveals = 0,
      follows = 0;
    const mask = {
      lengthM: 4,
      widthM: 2,
      alpha: { columns: 80, rows: 40, solid: new Uint8Array(3200).fill(1) },
    };
    const renderer = {
      documentFromViewport: (p) => ({ ...p }),
      viewportFromDocument: (p) => ({ ...p }),
      documentPoint: (p) => ({ ...p }),
      worldFromDocument: (p) => ({ ...p }),
      world: (p) => ({ ...p }),
      documentScale: () => 1,
      virtualOffset: () => ({ x: 0, y: 0 }),
      vehicleMarkerAt: (point) => (marker && point.x >= 810 && point.y <= 80 ? marker : null),
      revealVehicle() {
        reveals++;
      },
      resumeFollow() {},
      followDocument() {
        follows++;
      },
      interruptFollow() {},
    };
    const collisions = {
      vehicleMask: () => mask,
      setHoveredVehicle() {},
      step() {
        collisionSteps++;
      },
    };
    const options = {
      overlay: true,
      canPlaceManually: true,
      showVehicle: true,
      showToolbar: true,
      onCarClick() {},
    };
    const game = {
      focusVehicle: vehicle,
      playerVehicle: vehicle,
      getVehicle: (id) => (id === vehicle.id ? vehicle : undefined),
    };
    const pointer = createBrowserPointer(
      {
        canvas,
        sim,
        renderer,
        collisions,
        game,
      },
      {
        options: () => options,
        activity: () => activities++,
        toolbar: () => toolbar,
        paintedCar: (paintedSim = sim) => ({
          mask,
          shape: {
            center: { ...paintedSim.body.position },
            forward: { x: 1, y: 0 },
            side: { x: 0, y: 1 },
            halfLength: 40,
            halfWidth: 20,
          },
        }),
        beginPlacement() {
          started++;
          sim.resetAtCurrentPose();
        },
        carClicked() {
          clicks++;
        },
      },
    );
    const resources = new BrowserResources();
    resources.own(() => pointer.dispose());
    pointer.listen(resources);
    const event = (x, y) => ({
      clientX: x,
      clientY: y,
      pointerId: 1,
      target,
      isPrimary: true,
      button: 0,
      timeStamp: 100,
      shiftKey: false,
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {
        this.stopped = true;
      },
      composedPath: () => [target],
    });
    win.emit('pointerdown', event(100, 100));
    assert.equal(activities, 0, 'clicking/hovering do not count as play');
    win.emit('pointermove', event(103, 100));
    assert.equal(started, 0, 'a click-sized movement does not begin placement');
    win.emit('pointermove', event(120, 100));
    assert.ok(activities > 0, 'dragging counts as play');
    assert.equal(started, 1);
    assert.equal(pointer.moved, true);
    assert(collisionSteps > 1, 'drag sweeps through collision checks rather than teleporting');
    assert.deepEqual(sim.body.velocity, { x: 0, y: 0 });
    assert.equal(sim.body.spin, 0);
    assert(target.captures.has(1));
    win.emit('pointerup', event(120, 100));
    assert.equal(pointer.moved, false);
    assert.equal(target.captures.size, 0, 'pointer capture ends with placement');
    win.emit('click', event(120, 100));
    assert.equal(clicks, 0, 'drag completion suppresses its synthetic click');
    win.emit('click', event(120, 100));
    assert.equal(clicks, 1, 'ordinary vehicle clicks still activate');
    win.emit('pointermove', event(120, 100));
    pointer.present();
    assert.equal(toolbar.dataset.visible, 'true');
    assert.equal(toolbar.inert, false);
    assert.equal(root.style.cursor, 'pointer', 'only the painted car owns the hand cursor');
    win.emit('pointermove', event(50, 35));
    assert.equal(
      root.style.cursor,
      'crosshair',
      'toolbar approach area immediately restores the host cursor',
    );
    win.emit('pointermove', event(120, 100));
    assert.equal(root.style.cursor, 'pointer');
    sim.body.position = { x: 400, y: 400 };
    pointer.present();
    assert.equal(
      root.style.cursor,
      'crosshair',
      'a car moving away from a stationary pointer clears its cursor immediately',
    );
    sim.body.position = { x: 120, y: 100 };
    win.emit('pointermove', event(120, 100));
    const touchMove = {
      touches: [{}],
      prevented: false,
      preventDefault() {
        this.prevented = true;
      },
    };
    win.emit('touchmove', touchMove);
    assert.equal(touchMove.prevented, false, 'ordinary page touches can scroll');
    win.emit('pointerdown', { ...event(120, 100), pointerType: 'touch' });
    const touchFollows = follows;
    win.emit('touchmove', touchMove);
    assert.equal(touchMove.prevented, true, 'a vehicle touch prevents native scrolling');
    win.emit('pointermove', { ...event(120, 160), pointerType: 'touch' });
    assert.equal(follows, touchFollows, 'touch dragging does not scroll the camera');
    const pinch = {
      touches: [{}, {}],
      prevented: false,
      preventDefault() {
        this.prevented = true;
      },
    };
    win.emit('touchmove', pinch);
    assert.equal(pinch.prevented, false, 'multiple fingers retain native zoom gestures');
    win.emit('pointerup', { ...event(120, 160), pointerType: 'touch' });
    touchMove.prevented = false;
    win.emit('touchmove', touchMove);
    assert.equal(touchMove.prevented, false, 'page scrolling resumes when the vehicle is released');
    marker = vehicle;
    sim.body.position = { x: 100, y: -4000 };
    const beforeReveal = { ...sim.body.position };
    win.emit('pointerdown', event(850, 40));
    win.emit('pointerup', event(850, 40));
    assert.equal(reveals, 1, 'clicking the marker requests a smooth reveal');
    assert.deepEqual(sim.body.position, beforeReveal, 'reveal clicks do not move the vehicle');
    win.emit('click', event(850, 40));
    const beforeSteps = collisionSteps,
      beforeFollows = follows;
    win.emit('pointerdown', event(850, 40));
    win.emit('pointermove', event(300, 200));
    assert.equal(pointer.moved, true);
    assert.deepEqual(
      sim.body.position,
      { x: 300, y: 200 },
      'marker dragging fetches the car under the pointer',
    );
    assert.equal(
      collisionSteps - beforeSteps,
      1,
      'fetching a marker does not sweep across the off-screen gap',
    );
    assert.equal(follows, beforeFollows, 'the page stays still while fetching the off-screen car');
    win.emit('pointermove', event(320, 220));
    win.emit('pointerup', event(320, 220));
    win.emit('click', event(320, 220));
    assert.equal(reveals, 1, 'dropping a marker never reveals or opens the dialog');
    win.emit('pointerdown', event(850, 40));
    win.emit('pointercancel', { ...event(850, 40), type: 'pointercancel' });
    assert.equal(reveals, 1, 'canceling a marker press does not reveal the car');
    options.canPlaceManually = false;
    win.emit('pointerdown', event(850, 40));
    win.emit('pointermove', event(400, 300));
    assert.equal(
      pointer.moved,
      false,
      'manual placement restrictions also apply to marker dragging',
    );
    win.emit('pointerup', event(850, 40));
    assert.equal(reveals, 2, 'reveal remains available when placement is disabled');
    marker = null;
    resources.dispose();
    assert.equal(root.style.cursor, 'crosshair', 'disposal restores the host cursor');
    assert.equal(toolbar.inert, true);
    assert.equal(timers.size, 0, 'owned hover/click timers are canceled');
    assert.equal(
      [...win.listeners.values(), ...canvas.listeners.values()].reduce(
        (sum, set) => sum + set.size,
        0,
      ),
      0,
      'all pointer listeners are released',
    );
    const markerCamera = { width: 900, height: 600, zoom: 1, screen: (point) => ({ ...point }) };
    const painter = new VehiclePainter(markerCamera);
    const markerImage = { naturalWidth: 400, naturalHeight: 200 };
    painter.imageFor = () => markerImage;
    let centers = [],
      arcs = [],
      drawnImages = [];
    const context = {
      save() {},
      restore() {},
      beginPath() {},
      fill() {},
      stroke() {},
      clip() {},
      closePath() {},
      fillRect() {},
      fillText() {},
      drawImage(image) {
        drawnImages.push(image);
      },
      setLineDash() {},
      moveTo() {},
      lineTo() {},
      rotate() {},
      translate(x, y) {
        centers.push({ x, y });
      },
      roundRect() {},
      arc(_x, _y, radius) {
        arcs.push(radius);
      },
    };
    for (const point of [
      { x: -500, y: 300 },
      { x: 1400, y: 300 },
      { x: 450, y: -500 },
      { x: 450, y: 1100 },
      { x: -500, y: -500 },
      { x: 1400, y: -500 },
      { x: -500, y: 1100 },
      { x: 1400, y: 1100 },
    ]) {
      sim.body.position = point;
      centers = [];
      arcs = [];
      drawnImages = [];
      painter.drawVehicleMarkers(context, [vehicle], true);
      const center = centers[0];
      assert(
        center.x >= 40 && center.x <= 860 && center.y >= 40 && center.y <= 560,
        'all eight directions keep the complete marker inside the viewport',
      );
      assert.equal(painter.markerAt(center), vehicle, 'drawn center and hit target agree');
      assert.equal(
        painter.markerAt({ x: center.x + 40, y: center.y + 40 }),
        null,
        'empty square corners are not clickable',
      );
      assert.equal(painter.markerAt({ x: center.x + 70, y: center.y }), null);
      assert.ok(arcs.includes(28), 'the marker is circular for every direction');
      assert.deepEqual(drawnImages, [markerImage], 'the marker draws the actual vehicle image');
    }
    painter.drawVehicleMarkers(context, [vehicle], false);
    assert.equal(painter.markerAt(centers[0]), null, 'disabled markers cannot be clicked');
    sim.body.position = { x: 450, y: 300 };
    centers = [];
    painter.drawVehicleMarkers(context, [vehicle], true);
    assert.equal(centers.length, 0, 'visible cars have no edge marker');
    console.log(
      'Browser pointer passed: car/marker drag, smooth-reveal requests, collision-safe fetch, placement restrictions, cancellation, eight-direction marker geometry, hit targets, hover controls and cleanup.',
    );
  } finally {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete globalThis[key];
      else vi.stubGlobal(key, value);
  }
});
