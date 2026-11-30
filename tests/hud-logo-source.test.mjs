import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

test('UI logo matches its canonical SVG', async () => {
  const [{ joyRideLogo }, svg] = await Promise.all([
    import('../packages/ui/src/brand/logo.ts'),
    readFile(new URL('../packages/ui/assets/joy-ride-logo.svg', import.meta.url), 'utf8'),
  ]);
  const parts = new Map(
    [...svg.matchAll(/<path\b([^>]+)\/>/g)].map(([, attributes]) => [
      attributes.match(/\bdata-part="([^"]+)"/)?.[1],
      attributes.match(/\bd="([^"]+)"/)?.[1],
    ]),
  );
  assert.equal(parts.size, 2);
  assert.equal(joyRideLogo.viewBox, svg.match(/\bviewBox="([^"]+)"/)[1]);
  assert.equal(joyRideLogo.wordmarkPath, parts.get('wordmark'));
  assert.equal(joyRideLogo.crownPath, parts.get('crown'));
  assert.equal(joyRideLogo.path, parts.get('wordmark') + parts.get('crown'));
  execFileSync(process.execPath, [
    new URL('../packages/ui/scripts/sync-logo.ts', import.meta.url).pathname,
    '--check',
  ]);
});
