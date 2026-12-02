import { test } from 'vitest';
import assert from 'node:assert/strict';
test('playground configuration regressions', async () => {
  {
    const {
      createPlaygroundConfiguration,
      parsePlaygroundConfiguration,
      NonSerializableDependencyError,
    } = await import('../packages/engine/src/authoring/config/configuration.ts');
    const configuration = createPlaygroundConfiguration({
      audioSet: 'cc0-preview',
      persist: { vehicle: false, audio: true },
      definitions: {
        liquids: { ink: { base: 'paint', color: '#5271ff' } },
        vehicles: {
          artist: { base: 'mazda-mx5-nd-2019', slots: { 1: { action: 'eject', liquid: 'ink' } } },
        },
      },
      player: { vehicle: 'artist', appearance: 'dark' },
      bindings: [{ target: '.title', spec: { breakable: true, burnable: true } }],
      routes: { delivery: { stops: ['first', 'last'] } },
      objectives: {
        supplies: { type: 'collect', count: 3 },
        cleanup: { type: 'crush', count: 2 },
        score: { type: 'score', points: 100 },
      },
      game: { masterVolume: 0.2 },
      dialog: { dialogTheme: 'dark' },
    });
    assert.deepEqual(
      parsePlaygroundConfiguration(JSON.parse(JSON.stringify(configuration))),
      configuration,
    );
    assert.equal(configuration?.game.masterVolume, 0.2);
    assert.equal(configuration.audioSet, 'cc0-preview');
    assert.deepEqual(configuration.persist, { vehicle: false, audio: true });
    assert.equal(configuration.dialog.dialogTheme, 'dark');
    assert.equal(configuration.version, 3);
    assert.equal(
      'settings' in configuration,
      false,
      'saved inputs keep game and dialog at the top level',
    );
    const { sfwRuntimeOptions } = await import('../packages/engine/src/options/runtime-options.ts');
    const passive = createPlaygroundConfiguration({
      ...sfwRuntimeOptions,
      game: { ...sfwRuntimeOptions.game, masterVolume: 0 },
    });
    assert.equal(
      passive.game.vehicleDestructible,
      false,
      'partial runtime options retain preset values',
    );
    assert.throws(
      () =>
        createPlaygroundConfiguration({
          player: { vehicle: 'mazda-mx5-nd-2019', driver: 'follow' },
        }),
      /unknown option/,
      'player configuration cannot smuggle driver fields',
    );
    assert.equal(configuration.definitions?.vehicles?.artist.slots?.[1] && true, true);
    assert(Object.isFrozen(configuration));
    assert(Object.isFrozen(configuration.definitions?.vehicles?.artist.slots));
    assert.throws(() => createPlaygroundConfiguration({ root: '#playground' }), /Unknown/);
    assert.throws(
      () => createPlaygroundConfiguration({ game: { masterVolume: NaN } }),
      NonSerializableDependencyError,
    );
    assert.throws(() => createPlaygroundConfiguration({ game: { quality: 'missing' } }), /quality/);
    assert.throws(
      () =>
        createPlaygroundConfiguration({
          definitions: { objects: { fuel: { combustible: true, breakable: true } } },
        }),
      /excludes/,
    );
    assert.throws(() => createPlaygroundConfiguration({ workMode: { sfw: true } }), /Unknown/);
    assert.throws(() => createPlaygroundConfiguration({ extra: true }), /Unknown/);
    assert.throws(() => createPlaygroundConfiguration({ audioSet: '../unsafe' }), /Audio set/);
    assert.throws(
      () => createPlaygroundConfiguration({ persist: { vehicle: 'false' } }),
      /persist.vehicle/,
    );
    assert.throws(
      () =>
        createPlaygroundConfiguration({
          entry: { target: { xPx: 1, yPx: 2 }, approach: { distancePx: -1 } },
        }),
      /entry.approach.distancePx/,
    );
    assert.throws(
      () => createPlaygroundConfiguration({ entry: { target: '#parking', unexpected: true } }),
      /Unknown entry field/,
    );
    assert.throws(() => createPlaygroundConfiguration({ dialogTheme: 'dark' }), /Unknown/);
    assert.throws(
      () => createPlaygroundConfiguration({ dialog: { dialogTheme: 'neon' } }),
      /dialog theme/,
    );
    assert.throws(
      () => createPlaygroundConfiguration({ settings: { autoPaint: true } }),
      /Unknown playground configuration field/,
    );
    assert.throws(() => parsePlaygroundConfiguration({ ...configuration, version: 1 }), /version/);
    assert.throws(() => parsePlaygroundConfiguration({ ...configuration, extra: true }), /Unknown/);
    const cyclic = {};
    cyclic.self = cyclic;
    assert.throws(() => createPlaygroundConfiguration(cyclic), NonSerializableDependencyError);
    console.log(
      'Portable playground configuration passed: strict serialization, validation, round-trip, options and immutable output.',
    );
  }
});
