import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../../..');
const output = resolve(repo, 'packages/embed/dist');
const files = await readdir(output);
for (const required of [
  'index.js',
  'embed.js',
  'react.js',
  'bookmarklet.js',
  'index.d.ts',
  'react.d.ts',
  'bookmarklet.d.ts',
]) {
  if (!files.includes(required)) throw new Error(`Missing package output: ${required}`);
}

for (const file of files.filter((name) => name.endsWith('.d.ts'))) {
  const path = resolve(output, file);
  const declaration = await readFile(path, 'utf8');
  await writeFile(path, declaration.replaceAll('@joy-ride/embed', '@joy-ride/game'));
}

const source: Record<string, unknown> = JSON.parse(
  await readFile(resolve(repo, 'package.json'), 'utf8'),
);
const manifest = Object.fromEntries(
  [
    'name',
    'version',
    'description',
    'type',
    'repository',
    'homepage',
    'bugs',
    'license',
    'keywords',
    'files',
    'sideEffects',
    'types',
    'exports',
    'peerDependencies',
    'peerDependenciesMeta',
  ]
    .filter((key) => key in source)
    .map((key) => [key, source[key]]),
);
await writeFile(resolve(output, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
for (const file of ['README.md', 'LICENSE.md', 'THIRD_PARTY_NOTICES.md']) {
  await cp(resolve(repo, file), resolve(output, file));
}
