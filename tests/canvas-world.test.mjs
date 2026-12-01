import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('canvas world regressions', async () => {
  {
    const [
      { CanvasScene },
      { validateLevel },
      { worldToScene, sceneToWorld, worldPixelsPerMeter },
      { convexContact, sweepConvex },
      { Simulation },
      { Renderer },
      { RenderSurface },
      { RenderCamera },
      { VolumetricEffects },
      { GameEvents },
      { GameWorld },
      { vehiclePresets },
    ] = await Promise.all([
      import('../packages/engine/src/game/canvas/canvas-scene.ts'),
      import('../packages/engine/src/game/canvas/canvas-level.ts'),
      import('../packages/engine/src/game/scene-geometry.ts'),
      import('../packages/engine/src/physics/collision/convex-contact.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/rendering/renderer.ts'),
      import('../packages/engine/src/rendering/render-surface.ts'),
      import('../packages/engine/src/rendering/scene/render-camera.ts'),
      import('../packages/engine/src/rendering/fluid/volumetric-effects.ts'),
      import('../packages/engine/src/game/game-events.ts'),
      import('../packages/engine/src/game/game-world.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const rectangle = (id, x, y, health) => ({
      id,
      position: { x, y },
      shape: { type: 'rectangle', width: 2, height: 2 },
      ...(health === undefined ? {} : { breakable: { health } }),
      points: 50,
    });
    const definition = {
      version: 1,
      spawn: { position: { x: 0, y: -8 } },
      objects: [
        rectangle('crate', 0, 0, 40),
        rectangle('wall', 8, 0),
        {
          id: 'circle',
          position: { x: 20, y: 5 },
          shape: { type: 'circle', radius: 2 },
          breakable: { health: 60 },
        },
        {
          id: 'wedge',
          position: { x: -10, y: 3 },
          angle: 0.4,
          shape: {
            type: 'polygon',
            vertices: [
              { x: -2, y: -1 },
              { x: 2, y: -1 },
              { x: 0, y: 2 },
            ],
          },
        },
      ],
    };
    assert.deepEqual(validateLevel(JSON.parse(JSON.stringify(definition))), definition);
    for (const patch of [
      { health: 80 },
      { burnLifetime: 12 },
      { combustible: 'false' },
      { solid: 'false' },
      { surface: 'grid' },
      { trigger: true },
      { crushable: true },
    ])
      assert.throws(
        () =>
          validateLevel({ ...definition, objects: [{ ...rectangle('invalid', 0, 0), ...patch }] }),
        undefined,
        'unsupported or legacy canvas behaviors fail at runtime',
      );
    const artwork = new CanvasScene({
      ...definition,
      objects: [{ ...rectangle('art', 0, 0), breakable: { health: 80 } }],
    });
    const artworkRay = [worldToScene({ x: -5, y: 0 }), worldToScene({ x: 5, y: 0 }), 0];
    artwork.flameContact(...artworkRay, 10);
    assert.equal(
      artwork.getObject('art').health,
      80,
      'breakable-only objects do not burn or take implicit flame damage',
    );
    for (let i = 0; i < 5; i++) artwork.bulletImpact(...artworkRay);
    assert.equal(
      artwork.getObject('art').burnStage,
      'intact',
      'low health does not imply a burning capability',
    );
    const disabled = new CanvasScene({
      ...definition,
      objects: [{ ...rectangle('disabled', 0, 0), enabled: false }],
    });
    assert.equal(
      disabled.projectileHit(...artworkRay),
      null,
      'disabled canvas objects do not collide',
    );
    assert.throws(
      () =>
        validateLevel({
          ...definition,
          objects: [{ ...definition.objects[0], burnable: true, combustible: true }],
        }),
      /combustible excludes/,
    );
    assert.throws(
      () =>
        validateLevel({
          ...definition,
          objects: [
            {
              ...definition.objects[0],
              graphic: {
                path: 'M0 0h1v1z',
                viewBox: [0, 0, 1, 1],
                layers: [{ path: '', color: '#fff' }],
              },
            },
          ],
        }),
      /Invalid object graphic/,
    );
    assert.throws(() =>
      validateLevel({ ...definition, objects: [...definition.objects, definition.objects[0]] }),
    );
    assert.throws(() =>
      validateLevel({
        ...definition,
        objects: [
          {
            ...definition.objects[0],
            shape: {
              type: 'polygon',
              vertices: [
                { x: 0, y: 0 },
                { x: 2, y: 0 },
                { x: 1, y: 0.5 },
                { x: 2, y: 2 },
                { x: 0, y: 2 },
              ],
            },
          },
        ],
      }),
    );
    const scene = new CanvasScene(definition),
      events = new GameEvents();
    scene.setEvents(events);
    const ray = [worldToScene({ x: -5, y: 0 }), worldToScene({ x: 12, y: 0 }), 0];
    assert.equal(scene.projectileHit(...ray).objectId, 'crate', 'nearest world collider wins');
    assert.equal(
      scene.projectileHit(worldToScene({ x: 20, y: 10 }), worldToScene({ x: 20, y: 0 }), 0)
        .objectId,
      'circle',
    );
    for (let i = 0; i < 4; i++) scene.bulletImpact(...ray);
    assert.equal(scene.getObject('crate').destroyed, true);
    assert.equal(
      scene.projectileHit(...ray).objectId,
      'wall',
      'destroyed geometry no longer stops weapons',
    );
    let awards = 0;
    events.drain((event) => {
      if (event.kind === 'destructibleDestroyed') awards += event.points;
    });
    scene.bulletImpact(...ray);
    events.drain((event) => (awards += event.points ?? 0));
    assert.equal(awards, 50, 'one score event per destroyed object');
    const saved = scene.captureState();
    scene.setDefinition(definition);
    assert.equal(scene.getObject('crate').destroyed, false);
    scene.restoreState(saved);
    assert.equal(scene.getObject('crate').destroyed, true);
    scene.upsertObject({ ...rectangle('editable', 50, 20, 50), angle: 0.3 });
    assert.equal(scene.getObject('crate').destroyed, true, 'unrelated edits preserve live state');
    assert.equal(
      scene.projectileHit(worldToScene({ x: 45, y: 20 }), worldToScene({ x: 55, y: 20 }), 0)
        .objectId,
      'editable',
    );
    scene.removeObject('editable');
    assert.equal(
      scene.projectileHit(worldToScene({ x: 45, y: 20 }), worldToScene({ x: 55, y: 20 }), 0),
      null,
      'removal updates spatial index',
    );
    const giant = new CanvasScene({
      version: 1,
      spawn: { position: { x: 0, y: 0 } },
      objects: [
        {
          id: 'giant',
          position: { x: 0, y: 0 },
          shape: { type: 'rectangle', width: 100000, height: 100000 },
        },
      ],
    });
    assert.equal(
      giant.projectileHit(worldToScene({ x: -60000, y: 0 }), worldToScene({ x: 60000, y: 0 }), 0)
        .objectId,
      'giant',
      'large geometry and long sweeps do not expand an unbounded grid',
    );
    const before = scene.getDefinition();
    assert.throws(() =>
      scene.setDefinition({ ...definition, spawn: { position: { x: NaN, y: 0 } } }),
    );
    assert.deepEqual(scene.getDefinition(), before, 'invalid edit is atomic');
    const defaultBurn = new CanvasScene({
      version: 1,
      spawn: { position: { x: 0, y: 0 } },
      objects: [
        {
          id: 'fuel',
          position: { x: 0, y: 0 },
          shape: { type: 'circle', radius: 1 },
          combustible: true,
        },
      ],
    });
    defaultBurn.flameContact(worldToScene({ x: -3, y: 0 }), worldToScene({ x: 3, y: 0 }), 0, 1);
    assert.ok(
      defaultBurn.getObject('fuel').health < 100,
      'combustible objects receive a default health budget',
    );
    const half = (x, y, r) => [
      { x: x - r, y: y - r },
      { x: x + r, y: y - r },
      { x: x + r, y: y + r },
      { x: x - r, y: y + r },
    ];
    assert.equal(convexContact(half(0, 0, 1), half(5, 0, 1)), null);
    assert.equal(
      convexContact(half(0, 0, 1), half(0, 0, 4)).depth,
      5,
      'contained car must exit the entire collider',
    );
    assert.ok(
      Math.abs(sweepConvex({ x: -5, y: 0 }, { x: 5, y: 0 }, 0, half(0, 0, 1)) - 0.4) < 1e-8,
    );
    assert.equal(sweepConvex({ x: -5, y: 3 }, { x: 5, y: 3 }, 0.5, half(0, 0, 1)), null);
    const { dampCameraAngle } =
      await import('../packages/engine/src/rendering/scene/vehicle-camera.ts');
    const start = Math.PI - 0.04,
      target = -Math.PI + 0.04;
    const first = dampCameraAngle(start, target, 1 / 60, 0.25);
    assert.ok(
      first > start && first < start + 0.02,
      'Camera easing crosses ±pi using the short arc',
    );
    let sixty = 0,
      oneTwenty = 0;
    for (let i = 0; i < 60; i++) sixty = dampCameraAngle(sixty, 1, 1 / 60, 0.25);
    for (let i = 0; i < 120; i++) oneTwenty = dampCameraAngle(oneTwenty, 1, 1 / 120, 0.25);
    assert.ok(Math.abs(sixty - oneTwenty) < 1e-10, 'Heading damping is independent of frame rate');
    assert.equal(dampCameraAngle(0, 1, 0.016, 0), 1, 'Zero smoothing opts into immediate follow');
    const { vehicleCameraAnchor, vehicleCameraExtent } =
      await import('../packages/engine/src/rendering/scene/vehicle-camera.ts');
    // The real renderer's public coordinate conversions remain invertible under rotation.
    for (const scale of [0.2, 0.48, 1.5])
      for (const frame of [null, { x: 0, y: 0, width: 390, height: 280 }]) {
        const outputWidth = 390,
          outputHeight = 640,
          extent = vehicleCameraExtent(outputWidth, outputHeight, frame);
        const anchor = vehicleCameraAnchor(outputWidth, outputHeight, frame);
        const camera = Object.assign(Object.create(RenderCamera.prototype), {
          canvasWorld: true,
          cameraLock: true,
          outputWidth,
          outputHeight,
          cameraFrame: frame,
          width: extent / scale,
          height: extent / scale,
          regionScale: scale,
          camera: { x: 12700, y: -9100 },
        });
        const center = worldToScene(camera.camera);
        for (const heading of [-Math.PI, -Math.PI / 2, 0, 0.7, Math.PI / 2, Math.PI * 5]) {
          camera.cameraRotation = heading - Math.PI / 2;
          const forward = worldToScene({
            x: camera.camera.x + Math.cos(heading) * 8,
            y: camera.camera.y + Math.sin(heading) * 8,
          });
          const nose = camera.viewportFromDocument(forward);
          assert.ok(
            Math.abs(nose.x - anchor.x) < 1e-7 && nose.y < anchor.y,
            'Vehicle nose stays up at every heading/zoom',
          );
          const actual = camera.viewportFromDocument(center);
          assert.ok(
            Math.hypot(actual.x - anchor.x, actual.y - anchor.y) < 1e-7,
            'Car stays at its HUD-safe anchor',
          );
          for (const point of [
            { x: 0, y: 0 },
            { x: 390, y: 0 },
            { x: 0, y: 640 },
            { x: 390, y: 640 },
          ]) {
            const source = camera.documentFromViewport(point),
              projected = camera.viewportFromDocument(source);
            assert.ok(
              Math.hypot(projected.x - point.x, projected.y - point.y) < 1e-7,
              'Rotated pointer coordinates round trip',
            );
            const localX = (source.x - center.x) * scale,
              localY = (source.y - center.y) * scale;
            assert.ok(
              Math.abs(localX) <= extent / 2 + 1e-7 && Math.abs(localY) <= extent / 2 + 1e-7,
              'All rotated corners have scenery coverage',
            );
          }
        }
      }
    const { CanvasWorld } = await import('../packages/engine/src/game/canvas/canvas-world.ts');
    const preferenceCalls = [];
    const host = Object.assign(Object.create(CanvasWorld.prototype), {
      options: { cameraLock: true, viewScale: 0.36 },
      release() {},
      held: new Set(),
      sound: { setHorn() {} },
      addedInitialLiquids: [],
      actions: {},
      world: { restoreState() {}, sim: {} },
      paused: false,
      resetPoint: {},
      renderer: {
        setCameraLock(v) {
          preferenceCalls.push(['lock', v]);
        },
        setCanvasWorldScale(v) {
          preferenceCalls.push(['zoom', v]);
        },
      },
      loop: { reset() {} },
      focus() {},
    });
    host.reset();
    assert.deepEqual(
      preferenceCalls,
      [
        ['lock', true],
        ['zoom', 0.36],
      ],
      'Reset retains camera preferences',
    );
    host.canvas = { clientWidth: 1280, clientHeight: 720 };
    assert.deepEqual(host.getSafeViewport(), { x: 0, y: 0, width: 1280, height: 720 });
    const safeArea = { bottom: 60 };
    host.setSafeArea(safeArea);
    safeArea.bottom = 300;
    assert.deepEqual(
      host.getSafeViewport(),
      { x: 0, y: 0, width: 1280, height: 660 },
      'Fixed UI reserves CSS pixels without resizing the world canvas or retaining caller state',
    );
    host.canvas.clientHeight = 960;
    assert.equal(host.getSafeViewport().height, 900, 'Safe bounds follow viewport resizing');
    host.setSafeArea({ top: 20, right: 30, bottom: 60, left: 10 });
    assert.deepEqual(host.getSafeViewport(), { x: 10, y: 20, width: 1240, height: 880 });
    host.setSafeArea({ top: Infinity, right: -20, bottom: NaN, left: 2000 });
    assert.deepEqual(host.getSafeViewport(), { x: 1280, y: 0, width: 0, height: 960 });
    host.setSafeArea({ bottom: 2000 });
    assert.equal(host.getSafeViewport().height, 0, 'Oversized UI cannot create negative bounds');
    host.setSafeArea({});
    assert.equal(host.getSafeViewport().height, 960, 'Clearing insets restores the full viewport');
    // Stable scene coordinates never depend on page scroll or the camera position.
    const renderer = Object.assign(Object.create(RenderCamera.prototype), {
      canvasWorld: true,
      overlay: false,
      width: 1280,
      height: 720,
      zoom: worldPixelsPerMeter,
      baseZoom: worldPixelsPerMeter,
      regionScale: 1,
      canvasWorldScale: 1,
      camera: { x: 0, y: 0 },
      cameraFrame: null,
      lastFrame: 0,
      deadZone: false,
      originScroll: { x: 0, y: 0 },
    });
    const sim = new Simulation();
    sim.setMode('car');
    sim.setPreset({ ...vehiclePresets.porsche911997, image: undefined });
    sim.barrier = false;
    for (const point of [
      { x: 0, y: 0 },
      { x: 5000, y: -7000 },
      { x: -12000, y: 9000 },
    ]) {
      sim.body.position = { ...point };
      renderer.cameraStep(sim, 100);
      assert.deepEqual(renderer.documentPoint(point), worldToScene(point));
      assert.deepEqual(renderer.worldFromDocument(worldToScene(point)), point);
      assert.deepEqual(renderer.world(renderer.screen(point)), point);
      assert.deepEqual(sceneToWorld(worldToScene(point)), point);
    }
    renderer.cameraFrame = { x: 0, y: 0, width: 390, height: 280 };
    renderer.width = 390;
    renderer.height = 640;
    renderer.cameraStep(sim, 116);
    const framed = renderer.screen(sim.body.position);
    assert.ok(
      Math.abs(framed.x - 195) < 1e-8 && Math.abs(framed.y - 140) < 1e-8,
      'mobile framing stays clear of HUD',
    );
    // Presentation scaling keeps the smoke bitmap and aspect stable.
    const savedWindow = globalThis.window;
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    const fluidSizes = [];
    const view = Object.assign(new RenderCamera(false, true, () => {}), {
      regionScale: 0.48,
    });
    const volumetrics = Object.assign(Object.create(VolumetricEffects.prototype), {
      camera: view,
      smoke: {
        resize(w, h, ratio) {
          fluidSizes.push([Math.round(w * ratio), Math.round(h * ratio), w / h]);
        },
      },
      ghost: null,
    });
    const surface = new RenderSurface(
      {
        clientWidth: 885,
        clientHeight: 780,
        width: 0,
        height: 0,
        style: {},
        getContext: () => ({ setTransform() {} }),
      },
      view,
      false,
      true,
    );
    const aperture = Object.assign(Object.create(Renderer.prototype), {
      surface,
      liquidLayer: { resize() {} },
      volumetrics,
      combustion: { resize() {} },
    });
    for (const scale of [0.48, 0.46, 0.42, 0.38, 0.34, 0.3, 0.2784]) {
      view.regionScale = scale;
      aperture.resize();
    }
    assert.ok(
      fluidSizes.every(([w, h]) => w === fluidSizes[0][0] && h === fluidSizes[0][1]),
      'Presentation scaling reuses the physical smoke bitmap',
    );
    assert.ok(
      fluidSizes.every(([, , aspect]) => Math.abs(aspect - fluidSizes[0][2]) < 1e-12),
      'Smoke field aspect does not reallocate during camera easing',
    );
    if (savedWindow === undefined) delete globalThis.window;
    else vi.stubGlobal('window', savedWindow);
    renderer.cameraFrame = null;
    // Actual car collision response uses level geometry without a document or observer.
    const collisions = new CanvasScene({
      version: 1,
      spawn: { position: { x: 0, y: 0 } },
      objects: [rectangle('solid', 0, 0)],
    });
    sim.body.position = { x: -2, y: 0 };
    sim.body.velocity = { x: 10, y: 0 };
    sim.body.angle = 0;
    collisions.stepVehicle(sim, renderer, false);
    assert.ok(sim.body.position.x < -2.5, 'car separated from a world collider');
    assert.ok(sim.body.velocity.x <= 0.01, 'normal velocity stopped');
    const litCrate = new CanvasScene({
      version: 1,
      spawn: definition.spawn,
      objects: [{ ...rectangle('shadow-crate', 0, 0, 12), shadowHeightM: 1.2 }],
    });
    const shadowArea = { x: -200, y: -200, width: 400, height: 400 };
    assert.equal(litCrate.shadowCasters(shadowArea).length, 1);
    litCrate.bulletImpact({ x: -200, y: 0 }, { x: 200, y: 0 }, 0);
    assert.equal(
      litCrate.shadowCasters(shadowArea).length,
      0,
      'destroying a crate immediately retires its light occlusion',
    );
    const ghostX = sim.body.position.x;
    sim.body.position.x = -2;
    collisions.stepVehicle(sim, renderer, false, undefined, 'ghost', true);
    assert.equal(sim.body.position.x, -2);
    assert.notEqual(sim.body.position.x, ghostX);
    const lamp = {
      id: 'tutorial-parking/test/lamp',
      position: { x: 0, y: 0 },
      shape: { type: 'circle', radius: 0.25 },
      visible: false,
      shadowHeightM: 6.5,
    };
    const lampScene = new CanvasScene({ version: 1, spawn: definition.spawn, objects: [lamp] });
    sim.body.position = { x: lamp.position.x - 2, y: lamp.position.y };
    sim.body.velocity = { x: 10, y: 0 };
    lampScene.stepVehicle(sim, renderer, false);
    assert.ok(
      sim.body.position.x < lamp.position.x - 2,
      'a ground-painted lamp physically separates the actual car',
    );
    assert.ok(sim.body.velocity.x < 0.01, 'lamp poles stop normal vehicle motion');
    const planter = {
      id: 'test-planter',
      position: { x: 0, y: 0 },
      shape: { type: 'rectangle', width: 6, height: 2.6 },
      visible: false,
    };
    const planterScene = new CanvasScene({
      version: 1,
      spawn: definition.spawn,
      objects: [planter],
    });
    sim.body.angle = 0;
    sim.body.position = { x: planter.position.x, y: planter.position.y - 2 };
    sim.body.velocity = { x: 0, y: 10 };
    planterScene.stepVehicle(sim, renderer, false);
    assert.ok(
      sim.body.position.y < planter.position.y - 2,
      'a planted median physically separates the car at its rendered curb footprint',
    );
    assert.ok(sim.body.velocity.y < 0.01, 'raised planter curbs stop vehicle motion');
    const lampSaved = lampScene.captureState();
    lampScene.setObjectGroup('tutorial-parking/', []);
    assert.equal(
      lampScene.projectileHit(
        worldToScene({ x: lamp.position.x - 2, y: lamp.position.y }),
        worldToScene(lamp.position),
        0,
      ),
      null,
    );
    lampScene.restoreState(lampSaved);
    assert.ok(
      lampScene.projectileHit(
        worldToScene({ x: lamp.position.x - 2, y: lamp.position.y }),
        worldToScene(lamp.position),
        0,
      ),
      'checkpoint restores the matching pole collider',
    );
    // Constructing the engine with supplied geometry never creates the page adapter.
    const game = new GameWorld(
      null,
      { bindVehicle() {}, dispose() {} },
      {},
      () => ({}),
      false,
      scene,
    );
    assert.equal(game.collisions, scene);
    assert.equal(game.totalPoints, scene.totalPoints);
    game.dispose();
    const { TireMarkTiles } =
      await import('../packages/engine/src/rendering/marks/tire-mark-tiles.ts');
    const tiles = new TireMarkTiles();
    tiles.seed(
      [
        {
          from: { x: 0, y: 0 },
          point: { x: 2, y: 0 },
          widthM: 0.2,
          color: '#333',
          opacity: 1,
          angle: 0,
        },
      ],
      28,
    );
    tiles.pruneOutside({ x: 10000, y: 10000, width: 100, height: 100 });
    assert.equal(tiles.captureState().marks.length, 0, 'distant canvas paint history is retired');
    console.log(
      'Canvas world passed: DOM-free scene construction, JSON validation, convex/circle/rectangle geometry, swept hits, damage/score, checkpoints, ghost contacts, stable far-world coordinates, mobile camera framing, and history retirement.',
    );
  }
});
