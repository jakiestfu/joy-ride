import { cp, mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'dist');
const source = resolve(root, 'packages/embed/dist');
await mkdir(output, { recursive: true });
for (const entry of await readdir(source)) {
  if (
    entry !== 'embed.js' &&
    entry !== 'index.js' &&
    entry !== 'bookmarklet.js' &&
    entry !== 'embed-assets' &&
    entry !== 'embed-chunks'
  )
    continue;
  await cp(resolve(source, entry), resolve(output, entry), { recursive: true, force: true });
}
