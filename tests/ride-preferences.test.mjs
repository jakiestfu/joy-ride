import assert from 'node:assert/strict';
import { test, vi } from 'vitest';

test('stored preferences validate their shape and tolerate unavailable storage', async () => {
  const {
    preferenceStorageKey,
    readRidePreferences,
    resolvePersistOptions,
    saveAudioPreference,
    saveVehiclePreference,
  } = await import('../packages/browser/src/session/preferences.ts');
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  assert.deepEqual(resolvePersistOptions(), { vehicle: true, audio: true });
  assert.deepEqual(resolvePersistOptions({ audio: false }), { vehicle: true, audio: false });
  assert.throws(() => resolvePersistOptions({ vehicle: 'false' }), /persist.vehicle/);
  assert.throws(() => resolvePersistOptions({ unknown: true }), /Unknown persist field/);
  saveVehiclePreference('mazda-mx5-nd-2019', storage);
  saveAudioPreference({ masterVolume: 0.35, lastAudibleVolume: 0.35 }, storage);
  assert.deepEqual(readRidePreferences(storage), {
    vehicle: 'mazda-mx5-nd-2019',
    audio: { masterVolume: 0.35, lastAudibleVolume: 0.35 },
  });
  values.set(preferenceStorageKey, '{broken');
  assert.deepEqual(readRidePreferences(storage), {});
  values.set(
    preferenceStorageKey,
    '{"vehicle":"mazda-mx5-nd-2019","audio":{"masterVolume":2,"lastAudibleVolume":1}}',
  );
  assert.deepEqual(readRidePreferences(storage), { vehicle: 'mazda-mx5-nd-2019' });
  assert.deepEqual(
    readRidePreferences({
      getItem: () => {
        throw new Error('blocked');
      },
    }),
    {},
  );
});

test('embed restores preferences before its first render and respects disabled flags', async () => {
  const [{ createEmbedRuntime }, { BrowserResources }, preferences] = await Promise.all([
    import('../packages/embed/src/controller/controller-runtime.ts'),
    import('../packages/browser/src/browser-runtime.ts'),
    import('../packages/browser/src/session/preferences.ts'),
  ]);
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  vi.stubGlobal('localStorage', storage);
  try {
    preferences.saveVehiclePreference('mazda-mx5-nd-2019');
    preferences.saveAudioPreference({ masterVolume: 0, lastAudibleVolume: 0.35 });
    const build = (persist) => {
      const updates = [];
      const playground = {
        player: { update: (value) => updates.push(value) },
        route: () => {},
        world: {
          playerVehicle: null,
          cameraVehicle: null,
          points: 0,
          sim: { car: { preset: {} } },
          renderer: { loadVehicleImage: async () => {} },
        },
      };
      const resources = new BrowserResources();
      const runtime = createEmbedRuntime({
        options: {
          player: { vehicle: 'porsche-911-997' },
          game: { masterVolume: 0.7 },
          persist,
        },
        registry: { root: new EventTarget(), report: () => {} },
        resources,
        getDrive: () => ({ getPlayground: () => playground }),
        render: () => {},
        onDisposed: () => {},
      });
      return { runtime, resources, updates };
    };
    const restored = build(undefined);
    assert.equal(restored.runtime.presentation().preset.id, 'mazda-mx5-nd-2019');
    assert.equal(restored.runtime.controller.settings.game.masterVolume, 0);
    restored.runtime.onReady();
    assert.deepEqual(restored.updates.at(-1), { vehicle: 'mazda-mx5-nd-2019' });
    restored.runtime.toggleMute();
    assert.equal(restored.runtime.controller.settings.game.masterVolume, 0.35);
    assert.equal(preferences.readRidePreferences().audio.masterVolume, 0.35);
    restored.resources.dispose();

    const configured = build({ vehicle: false, audio: false });
    assert.equal(configured.runtime.presentation().preset.id, 'porsche-911-997');
    assert.equal(configured.runtime.controller.settings.game.masterVolume, 0.7);
    configured.runtime.onReady();
    assert.deepEqual(configured.updates, [{ vehicle: 'porsche-911-997' }]);
    configured.runtime.toggleMute();
    assert.equal(preferences.readRidePreferences().audio.masterVolume, 0.35);
    configured.resources.dispose();

    preferences.saveAudioPreference({ masterVolume: 0.2, lastAudibleVolume: 0.2 });
    const autoplay = build({ vehicle: false });
    assert.equal(autoplay.runtime.controller.settings.game.masterVolume, 0.2);
    assert.equal(autoplay.runtime.presentation().settings.masterVolume, 0);
    autoplay.runtime.onAudioInteraction();
    assert.equal(autoplay.runtime.controller.settings.game.masterVolume, 0.2);
    assert.equal(preferences.readRidePreferences().audio.masterVolume, 0.2);
    autoplay.resources.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});
