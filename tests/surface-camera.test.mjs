import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('surface camera regressions', async () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    getComputedStyle: globalThis.getComputedStyle,
  };
  try {
    const [
      { CameraRegions, cameraRegionScale, selectCameraRegion },
      { PageScene },
      { RenderCamera },
    ] = await Promise.all([
      import('../packages/engine/src/rendering/scene/camera-regions.ts'),
      import('../packages/engine/src/rendering/scene/page-scene.ts'),
      import('../packages/engine/src/rendering/scene/render-camera.ts'),
    ]);
    const broad = {
      element: { contains: (other) => other === small.element },
      bounds: { x: 10, y: 20, width: 500, height: 400 },
      fixed: true,
    };
    const small = {
      element: { contains: () => false },
      bounds: { x: 30, y: 40, width: 100, height: 80 },
      fixed: true,
    };
    assert.equal(
      selectCameraRegion([small, broad], { x: 50, y: 60 }),
      small,
      'nested region wins independent of DOM iteration order',
    );
    assert.equal(selectCameraRegion([broad], { x: 510, y: 50 }), null, 'exit edge releases region');
    assert.equal(cameraRegionScale(broad.bounds, { width: 1280, height: 720 }, 0.75), 0.75);
    const fit = cameraRegionScale(broad.bounds, { width: 1280, height: 720 });
    assert.ok(
      broad.bounds.width * fit < 1280 && broad.bounds.height * fit < 720,
      'auto fit includes clearance around region',
    );
    const properties = new Map();
    let virtualCameraAssignments = 0;
    const bodyDataset = new Proxy(
      {},
      {
        set(target, key, value) {
          if (key === 'jrVirtualCamera') virtualCameraAssignments++;
          return Reflect.set(target, key, value);
        },
      },
    );
    const root = {
      animate: () => ({ pause() {}, cancel() {}, effect: { setKeyframes() {} } }),
      getBoundingClientRect: () => ({}),
      style: { translate: '', scale: '', transformOrigin: '' },
      offsetLeft: 0,
      offsetTop: 0,
      offsetParent: null,
      matches: () => false,
    };
    vi.stubGlobal(
      'HTMLElement',
      class {
        static [Symbol.hasInstance](value) {
          return value === root;
        }
      },
    );
    vi.stubGlobal('window', {
      scrollX: 0,
      scrollY: 0,
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      scrollBy({ left, top }) {
        this.scrollX = Math.max(0, Math.min(1000, this.scrollX + left));
        this.scrollY = Math.max(0, Math.min(3000, this.scrollY + top));
      },
      scrollTo(x, y) {
        this.scrollX = x;
        this.scrollY = y;
      },
    });
    let renderer;
    const bounds = { x: 100, y: 400, width: 400, height: 300 };
    const element = {
      isConnected: true,
      closest: () => null,
      contains: () => false,
      getAttribute: (name) => (name === 'data-jr-camera' ? 'fixed' : null),
      getBoundingClientRect: () => {
        const offset = renderer.sceneScroll(),
          scale = renderer.documentProjection.scale;
        return {
          left: (bounds.x - offset.x) * scale,
          top: (bounds.y - offset.y) * scale,
          width: bounds.width * scale,
          height: bounds.height * scale,
        };
      },
    };
    vi.stubGlobal('document', {
      body: {
        children: [root],
        dataset: bodyDataset,
        style: {
          setProperty: (key, value) => properties.set(key, value),
          removeProperty: (key) => properties.delete(key),
        },
      },
      documentElement: { scrollWidth: 1280, scrollHeight: 4000 },
      querySelectorAll: () => [element],
    });
    vi.stubGlobal('getComputedStyle', () => ({ translate: 'none' }));
    const pageScene = new PageScene();
    renderer = Object.assign(Object.create(RenderCamera.prototype), {
      overlay: true,
      regionScale: 1,
      activeCameraRegion: null,
      pageScene,
      cameraRegions: new CameraRegions(pageScene),
      width: 1280,
      height: 720,
      canvas: { style: {}, width: 1280, height: 720 },
      ctx: { setTransform() {} },
      camera: { x: 0, y: 0 },
      zoom: 28,
      baseZoom: 28,
      speedScale: 1,
      zoomAnchor: { x: 0, y: 0 },
      originScroll: { x: 0, y: 0 },
      observedScroll: { x: 0, y: 0 },
      virtualScroll: { x: 0, y: 0 },
      requestResize() {
        this.resizeLayout(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
      },
      speedSamples: [],
      lastFrame: 0,
      followInterrupted: false,
      pageSize: { width: 1280, height: 4000 },
    });
    const sim = {
      body: { position: { x: (300 - 640) / 28, y: (360 - 500) / 28 }, velocity: { x: 0, y: 0 } },
      barrier: false,
      car: { preset: { geometry: { lengthM: 4.5 } } },
    };
    const before = renderer.documentPoint(sim.body.position);
    renderer.cameraStep(sim, 16);
    assert.equal(
      renderer.activeCameraRegion.element,
      element,
      'vehicle entry activates fixed region',
    );
    assert.ok(renderer.regionScale > 1, 'small region zooms in');
    assert.equal(new PageScene().scale, 1, 'another projection does not inherit this scene zoom');
    const center = renderer.viewportFromDocument({ x: 300, y: 550 });
    assert.ok(
      Math.abs(center.x - 640) < 0.001 && Math.abs(center.y - 360) < 0.001,
      'region center is physically centered',
    );
    const after = renderer.documentPoint(sim.body.position);
    assert.ok(
      Math.hypot(after.x - before.x, after.y - before.y) < 0.001,
      'zoom never moves vehicle in document space',
    );
    renderer.setCameraFrame({ x: 340, y: 0, width: 940, height: 720 });
    renderer.cameraStep(sim, 32);
    const safeCenter = renderer.viewportFromDocument({ x: 300, y: 550 });
    assert.ok(
      Math.abs(safeCenter.x - 810) < 0.001 && Math.abs(safeCenter.y - 360) < 0.001,
      'framing respects screen-space game controls',
    );
    renderer.setCameraFrame(null);
    renderer.cameraStep(sim, 48);
    const pointer = renderer.viewportFromDocument(before);
    const projected = renderer.documentFromViewport(pointer);
    assert.ok(
      Math.hypot(projected.x - before.x, projected.y - before.y) < 0.001,
      'pointer projection survives zoom',
    );
    const mapped = renderer.documentProjection.viewportRectToDocument(
      element.getBoundingClientRect(),
      renderer.virtualOffset(),
    );
    for (const key of ['x', 'y', 'width', 'height'])
      assert.ok(Math.abs(mapped[key] - bounds[key]) < 0.001, `DOM ${key} remains canonical`);
    const fixedScroll = renderer.sceneScroll();
    sim.body.position.x += 0.5;
    renderer.followDocument(sim);
    renderer.cameraStep(sim, 180);
    assert.deepEqual(
      renderer.sceneScroll(),
      fixedScroll,
      'camera stays fixed while vehicle moves inside',
    );
    sim.body.position = renderer.worldFromDocument({ x: 900, y: 900 });
    renderer.cameraStep(sim, 340);
    assert.equal(renderer.activeCameraRegion, null, 'leaving restores default camera');
    assert.equal(renderer.regionScale, 1);
    assert.equal(renderer.documentProjection.scale, 1);
    assert.equal(root.style.scale, '', 'host styling restored');
    const exited = renderer.documentPoint(sim.body.position);
    assert.ok(
      Math.abs(exited.x - 900) < 0.001 && Math.abs(exited.y - 900) < 0.001,
      'exit preserves world position',
    );
    const anchorBefore = renderer.viewportFromDocument(exited);
    for (let i = 1; i <= 18; i++) {
      renderer.slowMoZoom = 1 + i / 180;
      renderer.cameraStep(sim, 340 + i * 16);
      const anchorAfter = renderer.viewportFromDocument(exited);
      assert.ok(
        Math.hypot(anchorAfter.x - anchorBefore.x, anchorAfter.y - anchorBefore.y) < 0.001,
        'slow-mo zoom stays anchored on the car',
      );
      const canonical = renderer.documentPoint(sim.body.position);
      assert.ok(
        Math.hypot(canonical.x - exited.x, canonical.y - exited.y) < 1e-9,
        'zoom cannot move physics',
      );
    }
    assert.ok(
      Math.abs(renderer.regionScale - 1.1) < 1e-9,
      'slow-mo composes with presentation scale',
    );
    renderer.slowMoZoom = 1;
    renderer.cameraStep(sim, 700);
    assert.equal(renderer.documentProjection.scale, 1, 'slow-mo exit restores host page styles');
    renderer.setVirtualScroll({ x: 0, y: 0 });
    const assignmentsBefore = virtualCameraAssignments;
    renderer.setVirtualScroll({ x: 10, y: 0 });
    renderer.setVirtualScroll({ x: 20, y: 0 });
    assert.equal(
      virtualCameraAssignments - assignmentsBefore,
      1,
      'moving the virtual camera does not rewrite its body attribute each frame',
    );
    renderer.setVirtualScroll({ x: 0, y: 0 });
    // Marker reveals ease in presentation time without changing physics or jumping the follow camera.
    document.querySelectorAll = () => [];
    window.scrollX = window.scrollY = 0;
    let revealCamera;
    revealCamera = new RenderCamera(true, false, () => revealCamera.resizeLayout(1280, 720, 1));
    revealCamera.resizeLayout(1280, 720, 1);
    const parked = {
      body: {
        position: revealCamera.worldFromDocument({ x: 700, y: 2000 }),
        velocity: { x: 0, y: 0 },
      },
      barrier: false,
      car: { preset: { geometry: { lengthM: 4.5 } } },
    };
    const parkedPosition = { ...parked.body.position };
    revealCamera.revealVehicle(parked, 400);
    revealCamera.cameraStep(parked, 1000);
    assert.equal(window.scrollY, 0, 'reveal starts at the current camera instead of jumping');
    revealCamera.followDocument(parked);
    assert.equal(window.scrollY, 0, 'ordinary follow cannot jump ahead of the reveal');
    revealCamera.cameraStep(parked, 1200);
    assert.ok(
      window.scrollY > 0 && window.scrollY < 1640,
      'mid-ramp camera is between its endpoints',
    );
    revealCamera.cameraStep(parked, 1400);
    assert.equal(window.scrollY, 1640, 'reveal ends with the vehicle centered vertically');
    assert.deepEqual(parked.body.position, parkedPosition, 'reveal never teleports the car');
    revealCamera.revealVehicle(parked, 400);
    revealCamera.cameraStep(parked, 1500);
    revealCamera.interruptFollow();
    const interruptedScroll = revealCamera.sceneScroll();
    revealCamera.cameraStep(parked, 1700);
    assert.deepEqual(
      revealCamera.sceneScroll(),
      interruptedScroll,
      'user scrolling cancels an active reveal',
    );
    parked.body.position = revealCamera.worldFromDocument({ x: 700, y: 5000 });
    revealCamera.revealVehicle(parked, 0);
    revealCamera.cameraStep(parked, 1800);
    assert.ok(
      revealCamera.virtualOffset().y > 0,
      'reveal reaches cars beyond native scroll limits',
    );
    assert.ok(Math.abs(revealCamera.viewportFromDocument({ x: 700, y: 5000 }).y - 360) < 0.001);
    revealCamera.dispose();
    window.scrollX = 40;
    window.scrollY = 300;
    let checkpointCamera;
    checkpointCamera = new RenderCamera(true, false, () =>
      checkpointCamera.resizeLayout(1280, 720, 1),
    );
    checkpointCamera.resizeLayout(1280, 720, 1);
    const moving = {
      body: { position: { x: 2, y: 3 }, velocity: { x: 0, y: 0 } },
      barrier: false,
      car: { preset: { geometry: { lengthM: 4.5 } } },
    };
    checkpointCamera.slowMoZoom = 1.2;
    checkpointCamera.cameraStep(moving, 1900);
    const saved = checkpointCamera.captureState();
    const observedBefore = { ...saved.observedScroll };
    const projectedBefore = checkpointCamera.viewportFromDocument({ x: 500, y: 700 });
    const sceneBefore = checkpointCamera.sceneScroll();
    window.scrollX = 200;
    window.scrollY = 900;
    checkpointCamera.slowMoZoom = 1.5;
    checkpointCamera.cameraStep(moving, 2000);
    checkpointCamera.restoreState(saved);
    checkpointCamera.restorePresentation();
    assert.deepEqual(checkpointCamera.sceneScroll(), sceneBefore);
    assert.deepEqual(
      checkpointCamera.viewportFromDocument({ x: 500, y: 700 }),
      projectedBefore,
      'checkpoint restores the viewport projection after scroll and zoom changes',
    );
    assert.deepEqual(
      saved.observedScroll,
      observedBefore,
      'later scrolling cannot mutate a checkpoint',
    );
    checkpointCamera.dispose();
    console.log(
      'Camera regions passed: nested selection, fit/zoom, fixed framing, document/pointer alignment, entry/exit and cleanup.',
    );
  } finally {
    Object.entries(previous).forEach(([key, value]) => vi.stubGlobal(key, value));
  }
});
