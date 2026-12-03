import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
test('embed exports regressions', async () => {
  const entry = new URL('../packages/embed/dist/embed.js', import.meta.url);
  const { default: api } = await import(entry.href);
  const chunks = new URL('../packages/embed/dist/embed-chunks/', import.meta.url);
  const runtimeFile = readdirSync(chunks).find((name) => /^src-.*\.js$/.test(name));
  assert(runtimeFile, 'the runtime chunk is present');
  const runtime = new URL(runtimeFile, chunks);
  const popoverFile = readdirSync(chunks).find((name) => /^vehicle-popover-.*\.js$/.test(name));
  assert(popoverFile, 'the pause menu chunk is present');
  const popover = new URL(popoverFile, chunks);
  const popoverSource = readFileSync(popover, 'utf8');
  assert(popoverSource.includes('joy-pause-menu'), 'the pause menu styles load with its code');
  const distribution = readdirSync(chunks)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(new URL(name, chunks), 'utf8'))
    .join('\n');
  // Documentation can name editor panels; these controls belong only to its UI.
  for (const label of ['Save vehicle', 'Replace image'])
    assert(!distribution.includes(label), `Developer editor stays outside the runtime: ${label}`);

  assert(
    !readFileSync(runtime, 'utf8').includes('joy-pause-menu'),
    'the pause menu styles are not in the initial runtime',
  );
  assert(/\.\/EmbedPanel-[\w-]+\.js/.test(popoverSource), 'the embed panel is deferred');
  for (const method of [
    'mount',
    'availableVehicleTools',
    'define',
    'overlayZIndex',
    'listVehiclePresets',
  ])
    assert.equal(typeof api?.[method], 'function', `JoyRide.${method}`);
  assert.equal(api.active, undefined);
  for (const preset of api.listVehiclePresets())
    if (preset.image)
      assert(
        preset.image.src.startsWith('file:') && existsSync(fileURLToPath(preset.image.src)),
        `built-in ${preset.id} sprite is an adjacent asset`,
      );
  assert.equal(api.JoyRideEmbed, undefined, 'the retired global is not exported');
  assert.equal(api.defineLiquid, undefined, 'definitions use the shared catalog API');
  assert(Object.isFrozen(api.define({ objects: { timber: { breakable: true } } })));
  const safe = api.getMountPreset('sfw');
  assert.equal('allowVehicleEditing' in safe.dialog, false);
  assert.equal('workMode' in safe, false);
  const tools = api.availableVehicleTools(undefined, safe.game.toolsEnabled);
  assert.deepEqual(
    tools.map((tool) => tool.id),
    ['boost'],
  );
  console.log(
    'Built embed exposes the canonical JoyRide API and immutable definitions without legacy aliases.',
  );
});
