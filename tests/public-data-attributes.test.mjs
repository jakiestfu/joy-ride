import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'vitest';
import {
  publicDataAttributes,
  publicDataAttributeNames,
  publicDataAttributePrefixes,
} from '../packages/embed/src/configuration/public-attributes.ts';

test('public data attributes have one spelling and a documented consumer', async () => {
  assert.equal(new Set(publicDataAttributeNames).size, publicDataAttributeNames.length);
  const documentation = await readFile('packages/ui/src/documentation/api.md', 'utf8');
  const consumers = {
    entry: await readFile('packages/browser/src/vehicle/entry-marker.ts', 'utf8'),
    script: await readFile('packages/embed/src/startup/script-mount.ts', 'utf8'),
    objective:
      (await readFile('packages/engine/src/authoring/interactions/objectives.ts', 'utf8')) +
      (await readFile('packages/engine/src/authoring/interactions/zones.ts', 'utf8')),
    route: await readFile('packages/engine/src/authoring/interactions/zones.ts', 'utf8'),
    presentation: [
      await readFile('packages/engine/src/rendering/scene/page-layers.ts', 'utf8'),
      await readFile('packages/engine/src/rendering/scene/camera-regions.ts', 'utf8'),
      await readFile('packages/engine/src/physics/paint/auto-paint.ts', 'utf8'),
      await readFile('packages/browser/src/browser-pointer.ts', 'utf8'),
    ].join('\n'),
  };
  for (const [group, names] of Object.entries(publicDataAttributes)) {
    if (group === 'object') continue;
    for (const name of names) {
      assert(consumers[group].includes(name), `${name} has a consumer`);
      assert(documentation.includes(name), `${name} is documented`);
    }
  }
  assert(!publicDataAttributeNames.includes('data-jr-crushed-class'));
  assert(!publicDataAttributeNames.includes('data-jr-hud-speed'));
  assert.deepEqual(publicDataAttributePrefixes, ['data-jr-meta-']);
});
