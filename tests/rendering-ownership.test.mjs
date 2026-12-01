import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
test('rendering ownership regressions', async () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    Image: globalThis.Image,
  };
  try {
    const [{ RenderCamera }, { VehiclePainter }, { Simulation }, { vehiclePresets }] =
      await Promise.all([
        import('../packages/engine/src/rendering/scene/render-camera.ts'),
        import('../packages/engine/src/rendering/vehicle/vehicle-painter.ts'),
        import('../packages/engine/src/vehicle/simulation.ts'),
        import('../packages/engine/src/vehicle/presets.ts'),
      ]);
    let imageCreates = 0,
      canvasCreates = 0;
    const context = new Proxy(
      {},
      {
        get(target, key) {
          return target[key] ?? (() => {});
        },
        set(target, key, value) {
          target[key] = value;
          return true;
        },
      },
    );
    const alphaStack = [];
    context.globalAlpha = 1;
    context.save = () => alphaStack.push(context.globalAlpha);
    context.restore = () => (context.globalAlpha = alphaStack.pop());
    vi.stubGlobal('window', { __driveDrawCounts: {} });
    vi.stubGlobal(
      'Image',
      class {
        complete = true;
        naturalWidth = 800;
        naturalHeight = 400;
        constructor() {
          imageCreates++;
        }
      },
    );
    vi.stubGlobal('document', {
      createElement(tag) {
        assert.equal(tag, 'canvas');
        canvasCreates++;
        return { width: 0, height: 0, getContext: () => context };
      },
    });
    const camera = new RenderCamera(false, true, () => camera.resizeLayout(900, 600, 2));
    camera.resizeLayout(900, 600, 2);
    for (const scale of [0.48, 1, 1.5, 3.5]) {
      camera.setCanvasWorldScale(scale, 4);
      assert.equal(
        camera.dpr / camera.presentationScale(),
        2,
        'zoomed canvas previews preserve retina output density',
      );
    }
    camera.setCanvasWorldScale(0.48);
    const initialCamera = camera.captureState();
    const worldPoint = { x: 140, y: -200 };
    const initialProjection = camera.viewportFromDocument(worldPoint);
    camera.setCanvasWorldScale(1.2);
    camera.restoreState(initialCamera);
    assert.deepEqual(
      camera.viewportFromDocument(worldPoint),
      initialProjection,
      'camera checkpoint restores projection without copying the resize callback',
    );
    assert(
      !('requestResize' in initialCamera) && !('pageScene' in initialCamera),
      'presentation resources remain owned by the camera',
    );
    const sim = new Simulation();
    sim.setMode('car');
    sim.setPreset(vehiclePresets.porsche911997);
    const painter = new VehiclePainter(camera);
    for (let frame = 0; frame < 120; frame++) {
      painter.carGround(context, sim, null, 1, true);
      painter.car(context, sim.body, sim, null, 0);
    }
    assert.equal(imageCreates, 1, 'steady frames share one loaded vehicle image');
    assert.equal(canvasCreates, 3, 'steady frames reuse the shadow source and both blur surfaces');
    assert.equal(window.__driveDrawCounts['shadow rebuilds'], 1, 'steady frames bake one shadow');
    assert.equal(
      window.__driveDrawCounts['shadow composites'],
      240,
      'two cached shadow composites per frame',
    );
    assert.equal(window.__driveDrawCounts['vehicle sprites'], 120, 'one vehicle sprite per frame');
    const groundAlphas = [];
    context.drawImage = () => groundAlphas.push(context.globalAlpha);
    context.globalAlpha = 0.25;
    painter.carGround(context, sim, null, 1, true);
    assert.ok(Math.abs(groundAlphas.at(-2) - 0.25 * 0.43) < 0.001);
    assert.ok(Math.abs(groundAlphas.at(-1) - 0.25 * 0.14) < 0.001);
    assert.equal(context.globalAlpha, 0.25, 'ground painter restores its caller opacity');
    context.globalAlpha = 1;
    sim.body.velocity = { x: 10, y: 2 };
    painter.updateCarPose(sim, 1 / 60);
    sim.body.velocity = { x: 15, y: 3 };
    painter.updateCarPose(sim, 1 / 60);
    const pose = painter.captureState();
    const offset = painter.carVisualOffset(sim);
    painter.reset();
    painter.restoreState(pose);
    assert.deepEqual(painter.carVisualOffset(sim), offset, 'suspension pose survives a checkpoint');
    assert(
      !('camera' in pose) && !('carImages' in pose) && !('pristineShadows' in pose),
      'pose checkpoints never clone material or camera owners',
    );
    painter.carGround(context, sim, null, 1, true);
    assert.equal(
      window.__driveDrawCounts['shadow rebuilds'],
      2,
      'restoring a checkpoint rebuilds invalidated materials exactly once',
    );
    console.log(
      'Rendering ownership passed: independent camera/pose checkpoints; 120 steady frames create one image, three shadow canvases, one shadow bake, 240 cached shadow composites and 120 vehicle sprites.',
    );
  } finally {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete globalThis[key];
      else vi.stubGlobal(key, value);
  }
});
