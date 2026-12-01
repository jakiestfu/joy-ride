import { test, vi } from 'vitest';
import assert from 'node:assert/strict';

test('renderer checkpoint restores settings and queued effects without replacing resources', async () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const context = { setTransform() {} };
  const canvas = () => ({
    clientWidth: 640,
    clientHeight: 360,
    width: 0,
    height: 0,
    style: {},
    getContext: (kind) => (kind === '2d' ? context : null),
  });
  try {
    vi.stubGlobal('window', { devicePixelRatio: 1, location: { search: '' } });
    vi.stubGlobal('document', { createElement: () => canvas() });
    const { Renderer } = await import('../packages/engine/src/rendering/renderer.ts');
    const renderer = new Renderer(canvas(), false, 'low', true);
    const reset = () => {};
    renderer.bindVehicle({
      pickupEffect: { reset },
      weapons: { rocket: { reset }, machineGuns: { reset }, flamethrower: { reset } },
    });
    try {
      renderer.setSurfaceTone('dark');
      renderer.setVehicleLighting({ headlights: false });
      renderer.setTireSmokeEnabled(false);
      renderer.queueExhaustPops([0.8]);
      const saved = renderer.captureState();
      const view = renderer.view;
      const volumetrics = renderer.volumetrics;
      const smoke = volumetrics.smoke;
      const combustion = renderer.combustion;
      const liquidLayer = renderer.liquidLayer;
      renderer.setVehicleLighting({ headlights: true });
      renderer.setTireSmokeEnabled(true);
      renderer.queueExhaustPops([0.6]);
      renderer.restoreState(saved);
      assert.equal(renderer.getVehicleLighting().headlights, false);
      assert.equal(renderer.tireSmokeEnabled, false);
      assert.equal(renderer.exhaustBursts.length, 1);
      assert.equal(renderer.view, view, 'camera remains a live resource');
      assert.equal(renderer.volumetrics, volumetrics, 'volumetric owner remains live');
      assert.equal(renderer.volumetrics.smoke, smoke, 'smoke resource remains live');
      assert.equal(renderer.combustion, combustion, 'combustion owner remains live');
      assert.equal(renderer.liquidLayer, liquidLayer, 'liquid owner remains live');
      renderer.exhaustBursts[0].intensity = 0;
      renderer.restoreState(saved);
      assert.ok(renderer.exhaustBursts[0].intensity > 0, 'checkpoint can be restored again');
      renderer.setVehicleLighting({ headlights: true });
      renderer.queueExhaustPops([0.6]);
      const restoreVehicles = renderer.vehicles.restoreState.bind(renderer.vehicles);
      let failOnce = true;
      renderer.vehicles.restoreState = (state) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('injected material restore failure');
        }
        restoreVehicles(state);
      };
      assert.throws(() => renderer.restoreState(saved), /injected material restore failure/);
      assert.equal(renderer.getVehicleLighting().headlights, true);
      assert.equal(renderer.exhaustBursts.length, 2, 'failed restore recovers queued effects');
      renderer.vehicles.restoreState = () => {
        throw new Error('persistent material restore failure');
      };
      assert.throws(
        () => renderer.restoreState(saved),
        (failure) =>
          failure instanceof AggregateError &&
          failure.errors.length === 2 &&
          failure.cause === failure.errors[1] &&
          failure.errors.every((entry) =>
            /persistent material restore failure/.test(entry.message),
          ),
        'failed rollback reports both the original and rollback errors',
      );
      renderer.vehicles.restoreState = restoreVehicles;
      saved.dispose();
    } finally {
      renderer.dispose();
    }
  } finally {
    error.mockRestore();
    if (previousWindow === undefined) delete globalThis.window;
    else vi.stubGlobal('window', previousWindow);
    if (previousDocument === undefined) delete globalThis.document;
    else vi.stubGlobal('document', previousDocument);
  }
});
