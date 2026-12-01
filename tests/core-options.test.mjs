import { test, expect } from 'vitest';
import { coreOptionEntries, optionDefinitions } from '../packages/engine/src/options/catalog.ts';
import {
  defaultDriveSettings,
  runtimeOptions,
  updateRuntimeOptions,
  visitorSettingsPatch,
} from '../packages/engine/src/playground/runtime-options.ts';
import { normalizeSessionOptions } from '../packages/browser/src/session/session-options.ts';
import { applyRenderingSettings } from '../packages/engine/src/options/render-options.ts';
import { defaultVehicleLighting } from '../packages/engine/src/rendering/vehicle/vehicle-lighting-config.ts';
import { optionReference } from '../scripts/sync-option-docs.ts';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { CanvasWorld } from '../packages/engine/src/game/canvas/canvas-world.ts';
import { resolveCoreOptions } from '../packages/engine/src/playground/runtime-options.ts';

test('every host uses the catalog defaults, including lighting', () => {
  const browser = normalizeSessionOptions({});
  const portable = runtimeOptions(defaultDriveSettings);
  const names = coreOptionEntries.map(({ category, key }) => `${category}.${key}`);
  expect(new Set(names).size).toBe(names.length);
  for (const entry of coreOptionEntries) {
    expect(entry.valid(entry.default), `${entry.category}.${entry.key} has a valid default`).toBe(
      true,
    );
    expect(portable[entry.category][entry.key]).toEqual(entry.default);
    expect(entry.storage === 'lighting' ? browser.lighting[entry.key] : browser[entry.key]).toEqual(
      entry.default,
    );
  }
  expect(defaultVehicleLighting).toEqual(
    Object.fromEntries(
      coreOptionEntries.filter((e) => e.storage === 'lighting').map((e) => [e.key, e.default]),
    ),
  );
  expect(Object.isFrozen(optionDefinitions.game.quality)).toBe(true);
});

test('game settings visibility only limits the visitor settings edits', () => {
  const locked = updateRuntimeOptions(defaultDriveSettings, {
    dialog: { showGameSettings: false },
  });
  const proposed = {
    quality: 'low',
    masterVolume: 0.3,
    autoPaint: true,
    toolsEnabled: false,
    viewportWalls: false,
    showGameSettings: true,
    showGithub: false,
    lighting: { ...defaultVehicleLighting, headlights: false, underglow: '#ffffff' },
  };
  const visitor = visitorSettingsPatch(locked, proposed);
  expect(visitor).toEqual({});
  expect(visitorSettingsPatch(defaultDriveSettings, proposed).toolsEnabled).toBe(false);
  expect(visitorSettingsPatch(defaultDriveSettings, proposed).autoPaint).toBe(true);
  expect(visitorSettingsPatch(defaultDriveSettings, proposed)).not.toHaveProperty(
    'showGameSettings',
  );
  expect(updateRuntimeOptions(locked, { game: { toolsEnabled: false } }).toolsEnabled).toBe(false);
  expect(normalizeSessionOptions({ showGameSettings: false }).canPlaceManually).toBe(true);
  expect(optionDefinitions.game.autoPaint.storage).toBe('field');
  const glowing = updateRuntimeOptions(defaultDriveSettings, { game: { underglow: '#102030' } });
  const cleared = visitorSettingsPatch(glowing, {
    lighting: { ...glowing.lighting, underglow: undefined },
  });
  expect(Object.hasOwn(cleared.lighting, 'underglow')).toBe(true);
  expect(cleared.lighting.underglow).toBe(undefined);
});

test('new performance options validate and export through the public configuration', () => {
  const next = updateRuntimeOptions(defaultDriveSettings, {
    game: { tireSmoke: false, vehicleShadows: false },
  });
  expect(runtimeOptions(next).game).toMatchObject({
    tireSmoke: false,
    vehicleShadows: false,
  });
  expect(() => updateRuntimeOptions(next, { game: { quality: 'pixel' } })).toThrow();
  const calls = [];
  const renderer = new Proxy({}, { get: (_, method) => (value) => calls.push([method, value]) });
  applyRenderingSettings(renderer, { ...next, quality: 'low', tireSmoke: true }, next);
  expect(calls).toEqual([
    ['setQuality', 'low'],
    ['setTireSmokeEnabled', true],
  ]);
});

test('canvas hosts consume shared settings without losing edited lighting or mute state', () => {
  const renderCalls = [],
    gameCalls = [],
    volumes = [];
  const renderer = new Proxy(
    {},
    { get: (_, method) => (value) => renderCalls.push([method, value]) },
  );
  const world = new Proxy({}, { get: (_, method) => (value) => gameCalls.push([method, value]) });
  const canvas = Object.assign(Object.create(CanvasWorld.prototype), {
    settings: resolveCoreOptions(),
    renderer,
    world,
    muted: false,
    scene: { showHealthBars: true },
    sound: {
      setMasterVolume: (value) => volumes.push(value),
      start: async () => {},
      setIdleSound() {},
    },
  });
  canvas.updateSettings({
    quality: 'low',
    toolsEnabled: false,
    masterVolume: 0.25,
    showHealthBars: false,
  });
  expect(renderCalls).toContainEqual(['setQuality', 'low']);
  expect(gameCalls).toEqual([['setToolsEnabled', false]]);
  expect(canvas.scene.showHealthBars).toBe(false);
  expect(volumes.at(-1)).toBe(0.25);
  canvas.setLighting({ headlights: false });
  canvas.updateSettings({ quality: 'medium' });
  expect(canvas.settings.lighting.headlights).toBe(false);
  canvas.setMuted(true);
  canvas.updateSettings({ masterVolume: 0.5 });
  expect(volumes.at(-1)).toBe(0);
  canvas.setMuted(false);
  expect(volumes.at(-1)).toBe(0.5);
});

test('the human-readable option reference stays synchronized with the catalog', async () => {
  const source = await readFile(
    new URL('../packages/ui/src/documentation/api.md', import.meta.url),
    'utf8',
  );
  const generated = source.split('<!-- options:start -->')[1].split('<!-- options:end -->')[0];
  const normalize = (value) =>
    value
      .trim()
      .split('\n')
      .filter((line) => !/^\|[\s-]+\|/.test(line))
      .map((line) =>
        line
          .split('|')
          .map((cell) => cell.trim())
          .join('|'),
      )
      .join('\n');
  expect(normalize(generated)).toBe(normalize(optionReference(coreOptionEntries)));
  for (const entry of coreOptionEntries)
    expect(generated).toContain('`' + entry.category + '.' + entry.key + '`');
  const example = generated.match(/```js\n([\s\S]*?)```/)[1];
  let settings;
  runInNewContext(example, {
    JoyRide: {
      mount: (options) => {
        settings = options;
      },
    },
  });
  expect(runtimeOptions(updateRuntimeOptions(defaultDriveSettings, settings))).toEqual(
    runtimeOptions(defaultDriveSettings),
  );
  for (const entry of coreOptionEntries) {
    const anchor = `jr-doc-option-${entry.category}-${entry.key.toLowerCase()}`;
    expect(example).toMatch(new RegExp(`// [^\\n]+\\n +${entry.key}:`));
    expect(generated).toMatch(new RegExp(`\\]\\(#${anchor}\\) +\\|`));
    expect(Object.hasOwn(settings[entry.category], entry.key)).toBe(true);
  }
});

test('breaking configuration rejects legacy groups and flags atomically', () => {
  for (const group of ['preferences', 'audio', 'rendering', 'policy', 'ui', 'camera', 'lighting'])
    expect(() => updateRuntimeOptions(defaultDriveSettings, { [group]: {} })).toThrow(/Unknown/);
  expect(() =>
    updateRuntimeOptions(defaultDriveSettings, { dialog: { allowVehicleEditing: false } }),
  ).toThrow(/Unknown/);
  expect(() => normalizeSessionOptions({ workMode: { toolsEnabled: false } })).toThrow(/Unknown/);
  expect(() => normalizeSessionOptions({ lighting: { underglowOpacity: 2 } })).toThrow(/Invalid/);
  expect(() => resolveCoreOptions({ lighting: { unknown: true } })).toThrow(/Unknown/);
  for (const key of [
    'smokeTint',
    'ghostStyle',
    'weaponCooldown',
    'showWeaponBar',
    'weaponsEnabled',
    'enabledTools',
    'underglowColor',
  ])
    expect(() => updateRuntimeOptions(defaultDriveSettings, { game: { [key]: true } })).toThrow(
      /Unknown/,
    );
  expect(() => updateRuntimeOptions(defaultDriveSettings, { game: { underglow: true } })).toThrow(
    /Invalid/,
  );
  expect(runtimeOptions(defaultDriveSettings)).toHaveProperty('game.quality', 'high');
});

test('game and dialog only accept properties owned by their catalog group', () => {
  for (const patch of [
    { game: { showVehicleNames: false } },
    { game: { accentColor: '#123456' } },
    { dialog: { hint: false } },
    { dialog: { showToolbar: false } },
    { dialog: { quality: 'low' } },
    { dialog: { underglow: '#123456' } },
  ])
    expect(() => updateRuntimeOptions(defaultDriveSettings, patch)).toThrow(/Unknown option/);
});
