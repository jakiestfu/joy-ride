import assert from 'node:assert/strict';
import { test } from 'vitest';

test('embed controller owns readiness, settings, UI state, and disposal', async () => {
  const [{ createEmbedRuntime }, { BrowserResources }] = await Promise.all([
    import('../packages/embed/src/controller/controller-runtime.ts'),
    import('../packages/browser/src/browser-runtime.ts'),
  ]);
  const root = new EventTarget();
  const registry = { root, report: () => {} };
  const resources = new BrowserResources();
  const updated = [];
  const routed = [];
  const anchor = { x: 12, y: 24 };
  let finishImage;
  const imageReady = new Promise((resolve) => {
    finishImage = resolve;
  });
  const playground = {
    player: { update: (value) => updated.push(value) },
    route: (id, value) => routed.push([id, value]),
    world: {
      playerVehicle: null,
      cameraVehicle: null,
      points: 0,
      sim: { car: { preset: { id: 'porsche-911-997' } } },
      renderer: { loadVehicleImage: () => imageReady },
    },
  };
  let drive = null;
  let renders = 0;
  let disposed = 0;
  const options = {
    game: { masterVolume: 0.4 },
    player: { vehicle: 'porsche-911-997' },
    routes: { delivery: { stops: ['start', 'end'] } },
  };
  const runtime = createEmbedRuntime({
    options,
    registry,
    resources,
    getDrive: () => drive,
    render: () => renders++,
    onDisposed: () => disposed++,
  });
  runtime.connect();
  const { controller } = runtime;
  assert.equal(runtime.presentation().settings.masterVolume, 0);
  assert.equal(controller.settings.game.masterVolume, 0.4);
  assert.equal(controller.player, null);
  assert.equal(controller.state, null);
  assert.throws(() => controller.openConfigure(), /initializing/);

  drive = { getPlayground: () => playground, getCarAnchor: () => anchor };
  assert.equal(controller.player, null, 'a mounted world remains unreadable until ready resolves');
  assert.equal(controller.state, null);
  runtime.onReady();
  let settled = false;
  void controller.ready.then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false, 'readiness waits for vehicle artwork');
  assert.equal(controller.player, null, 'the player remains unreadable while its image loads');
  finishImage();
  assert.equal(await controller.ready, controller);
  assert.equal(controller.player, playground.player);
  assert.equal(controller.state.points, 0);
  assert.deepEqual(updated, [options.player]);
  assert.deepEqual(routed, [['delivery', options.routes.delivery]]);
  assert.equal(controller.openConfigure(), true);
  assert.equal(runtime.ui.popoverAnchor, anchor);
  assert.equal(runtime.ui.popoverTab, 'vehicle');

  controller.updateSettings({ game: { masterVolume: 0 } });
  assert.equal(controller.settings.game.masterVolume, 0);
  assert.ok(renders >= 3, 'ready, configuration, and settings each refresh presentation');

  let disposeEvents = 0;
  controller.on('dispose', () => disposeEvents++);
  controller.dispose();
  assert.equal(disposeEvents, 1);
  assert.equal(disposed, 1);
  assert.equal(runtime.stopped, true);
  assert.equal(controller.player, null);
  assert.equal(controller.state, null);
  assert.throws(() => controller.updateSettings({}), /disposed/);
});
