import assert from 'node:assert/strict';
import { test } from 'vitest';
import { compactEmbedConfiguration } from '../packages/embed/src/configuration/compact-configuration.ts';
import {
  createPlaygroundConfiguration,
  defaultDriveSettings,
  runtimeOptions,
  sfwRuntimeOptions,
  updateRuntimeOptions,
} from '../packages/engine/src/public/playground.ts';
import { defaultVehicleSlots, vehiclePresets } from '../packages/engine/src/public/vehicles.ts';

test('embed code keeps authored changes while omitting preset and runtime defaults', () => {
  const { id: _id, ...bmw } = vehiclePresets.bmwM4;
  const oilSlot = { ...defaultVehicleSlots[1], liquid: 'demo-oil' };
  const full = createPlaygroundConfiguration({
    definitions: {
      liquids: { 'demo-oil': { base: 'oil', color: '#151919' } },
      vehicles: {
        selected: {
          base: vehiclePresets.bmwM4.id,
          ...bmw,
          slots: { 1: { action: 'eject', liquid: 'demo-oil' } },
        },
      },
    },
    player: {
      vehicle: 'selected',
      appearance: 'auto',
      slots: { ...defaultVehicleSlots, 1: oilSlot },
    },
    ...runtimeOptions(updateRuntimeOptions(defaultDriveSettings, sfwRuntimeOptions)),
  });
  const compact = compactEmbedConfiguration(full);
  assert.deepEqual(compact.definitions?.vehicles?.selected, {
    base: vehiclePresets.bmwM4.id,
    slots: { 1: { action: 'eject', liquid: 'demo-oil' } },
  });
  assert.deepEqual(compact.definitions?.liquids, {
    'demo-oil': { base: 'oil', color: '#151919' },
  });
  assert.deepEqual(compact.player, { vehicle: 'selected' });
  assert.equal(compact.workMode, undefined);
  assert.equal(compact.dialog.showLogo, false);
  assert.equal(compact.dialog.accentColor, '#000000');
  assert.equal(compact.game?.underglow, undefined);
  assert.equal(compact.game.vehicleDestructible, false);
});

test('embed code carries a single accent color and dialog font setting', () => {
  const full = createPlaygroundConfiguration({
    dialog: { accentColor: '#e8c344', dialogFontFamily: 'inherit' },
    game: { underglow: '#123456' },
  });
  const compact = compactEmbedConfiguration(full);
  assert.equal(compact.dialog.accentColor, '#e8c344');
  assert.equal(compact.dialog.dialogFontFamily, 'inherit');
  assert.equal(compact.game.underglow, '#123456');
});
