import assert from 'node:assert/strict';
import { test } from 'vitest';

test('embed presentation keeps export and audio choices in sync', async () => {
  const [
    { embedPresentationSnapshot },
    { createPlaygroundConfiguration, defaultDriveSettings, sfwRuntimeOptions },
    { vehiclePresets },
  ] = await Promise.all([
    import('../packages/embed/src/controller/presentation-state.ts'),
    import('../packages/engine/src/public/playground.ts'),
    import('../packages/engine/src/vehicle/presets.ts'),
  ]);
  const options = {};
  const input = {
    options,
    settings: { ...defaultDriveSettings, masterVolume: 0 },
    preset: vehiclePresets.porsche911997,
    popoverAnchor: null,
    popoverTab: 'vehicle',
    requestedMasterVolume: 0.7,
  };
  const pending = embedPresentationSnapshot(input);
  assert.equal(pending.embed.html, '', 'initial render has no portable configuration yet');
  assert.equal(pending.exportedConfiguration, undefined);
  embedPresentationSnapshot({
    ...input,
    exportConfiguration: () => {
      throw new Error('Closed menus must not export the page');
    },
  });

  const configuration = createPlaygroundConfiguration({});
  const configured = embedPresentationSnapshot({
    ...input,
    popoverAnchor: { x: 0, y: 0 },
    embedSettings: {
      ...sfwRuntimeOptions,
      dialog: { ...sfwRuntimeOptions.dialog, dialogTheme: 'dark' },
    },
    exportConfiguration: () => configuration,
  });
  assert.equal(configured.exportedConfiguration.workMode, undefined);
  assert.equal(configured.exportedConfiguration.dialog.dialogTheme, 'dark');
  assert.equal(configured.exportedConfiguration.dialog.showLogo, false);
  assert.equal(configured.exportedConfiguration.game.masterVolume, 0.7);
  assert.match(configured.embed.html, /dialogTheme/);
  assert.match(configured.embed.bookmarklet, /^javascript:/);

  const failed = embedPresentationSnapshot({
    ...input,
    popoverAnchor: { x: 0, y: 0 },
    exportConfiguration: () => {
      throw new Error('host asset cannot be exported');
    },
  });
  assert.equal(failed.embed.error, 'host asset cannot be exported');
  assert.equal(failed.embed.html, '');
});
