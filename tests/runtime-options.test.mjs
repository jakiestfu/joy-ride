import { test } from 'vitest';
import assert from 'node:assert/strict';
test('runtime options regressions', async () => {
  {
    const { defaultDriveSettings, runtimeOptions, updateRuntimeOptions } =
      await import('../packages/engine/src/options/runtime-options.ts');
    const { invokeHost } = await import('../packages/engine/src/game/host-callbacks.ts');
    const baseline = structuredClone(defaultDriveSettings);
    assert.equal(baseline.hint, false, 'the vehicle hint is opt-in');
    assert.equal(baseline.requireFocus, false);
    assert.equal(baseline.autoFocus, false);
    for (const requireFocus of [false, true, { text: 'Focus to drive' }]) {
      assert.deepEqual(
        updateRuntimeOptions(baseline, { game: { requireFocus } }).requireFocus,
        requireFocus,
      );
    }
    const patch = {
      game: {
        masterVolume: 0.25,
        quality: 'low',
        headlights: false,
        autoPaint: true,
        viewportWalls: false,
      },
      dialog: { dialogTheme: 'dark' },
    };
    const next = updateRuntimeOptions(defaultDriveSettings, patch);
    assert.equal(next.masterVolume, 0.25);
    assert.equal(next.quality, 'low');
    assert.equal(next.autoPaint, true);
    assert.equal(next.dialogTheme, 'dark');
    assert.equal(next.viewportWalls, false);
    assert.equal(next.lighting.headlights, false);
    assert.equal(next.lighting.taillights, true, 'partial lighting keeps unrelated defaults');
    const branded = updateRuntimeOptions(defaultDriveSettings, {
      game: { underglow: '#445566' },
      dialog: { accentColor: '#e8c344', dialogFontFamily: 'inherit' },
    });
    assert.equal(
      branded.lighting.underglow,
      '#445566',
      'dialog styling does not override game lighting',
    );
    assert.equal(runtimeOptions(branded).dialog.accentColor, '#e8c344');
    assert.equal(
      updateRuntimeOptions(branded, { game: { underglow: undefined } }).lighting.underglow,
      undefined,
      'undefined disables underglow',
    );
    assert.deepEqual(
      defaultDriveSettings,
      baseline,
      'options updates never mutate shared defaults',
    );
    const output = runtimeOptions(next);
    assert.equal(output.game.masterVolume, 0.25);
    assert.equal(output.game.quality, 'low');
    assert.equal(output.game.autoPaint, true);
    assert.equal(output.dialog.dialogTheme, 'dark');
    assert.equal(output.game.hint, false);
    assert.equal(output.game.viewportWalls, false);
    assert(Object.isFrozen(output));
    assert(Object.isFrozen(output.game));
    assert(Object.isFrozen(output.dialog.vehicleTabs));
    assert.throws(
      () => {
        output.game.masterVolume = 1;
      },
      TypeError,
      'readonly snapshots enforce their public contract',
    );
    for (const invalid of [
      { unknown: true },
      { game: { requireFocus: 'yes' } },
      { game: { requireFocus: { mystery: true } } },
      { game: { autoFocus: 'yes' } },
      { game: { clickToStartHint: {} } },
      { audio: { unexpected: false } },
      { game: { masterVolume: NaN } },
      { game: { masterVolume: 2 } },
      { game: { idleSound: 'false' } },
      { game: { quality: 'fastest' } },
      { camera: { viewportMode: 'fixed' } },
      { camera: { speedZoom: true } },
      { game: { underglow: true } },
      { game: { headlights: 'true' } },
      { game: { underglow: '#123' } },
      { game: { underglowOpacity: 2 } },
      { game: { autoPaint: 'true' } },
      { autoPaint: true },
      { dialog: { dialogTheme: 'neon' } },
      { dialog: { accentColor: 'purple' } },
      { dialog: { dialogFontFamily: '' } },
      { game: { hint: 'arrow keys' } },
      { game: { hint: { showAfter: -1 } } },
      { game: { hint: { placement: 'center' } } },
      { game: { hint: { dismiss: 'idle' } } },
      { game: { hint: { text: 12 } } },
      { game: { hint: { mystery: true } } },
    ]) {
      const saved = structuredClone(next);
      assert.throws(() => updateRuntimeOptions(next, invalid));
      assert.deepEqual(next, saved, 'rejected options updates leave live settings intact');
    }
    const customizedHint = updateRuntimeOptions(next, {
      game: { hint: { showAfter: 1500, placement: 'top', text: 'Drive', dismiss: 'click' } },
    });
    assert.deepEqual(customizedHint.hint, {
      showAfter: 1500,
      placement: 'top',
      text: 'Drive',
      dismiss: 'click',
    });
    assert.equal(updateRuntimeOptions(customizedHint, { game: { hint: false } }).hint, false);
    const errors = [];
    assert.equal(
      invokeHost(
        (error) => errors.push(error),
        (value) => value * 2,
        3,
      ),
      6,
    );
    assert.equal(
      invokeHost(
        (error) => errors.push(error),
        () => {
          throw new Error('Host failed');
        },
      ),
      undefined,
    );
    assert.equal(errors.length, 1);
    const originalError = console.error;
    let reporterFailures = 0;
    try {
      console.error = () => reporterFailures++;
      assert.doesNotThrow(() =>
        invokeHost(
          () => {
            throw new Error('Reporter failed');
          },
          () => {
            throw new Error('Host failed');
          },
        ),
      );
      assert.equal(reporterFailures, 1, 'a failed error callback cannot escape into the clock');
    } finally {
      console.error = originalError;
    }
    console.log(
      'Runtime options passed: grouped patches, strict validation, atomic rejection, immutable snapshots and host callback isolation.',
    );
  }
});
