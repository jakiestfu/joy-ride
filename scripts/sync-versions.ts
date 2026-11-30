import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source: Record<string, unknown> = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);
const version = source.version;
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version))
  throw new Error('The root package.json must define a valid release version.');

const check = process.argv.includes('--check');
const outdated: string[] = [];
for (const group of ['apps', 'packages']) {
  const entries = await readdir(join(root, group), { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = join(root, group, entry.name, 'package.json');
    const contents = await readFile(file, 'utf8').catch((error) => {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
        return null;
      throw error;
    });
    if (contents === null) continue;
    const manifest: Record<string, unknown> = JSON.parse(contents);
    if (manifest.version === version) continue;
    outdated.push(`${group}/${entry.name}/package.json`);
    if (!check) {
      manifest.version = version;
      await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
    }
  }
}

if (check && outdated.length)
  throw new Error(`Workspace versions differ from root ${version}: ${outdated.join(', ')}`);
console.log(
  check
    ? `All workspace versions match ${version}.`
    : `Synchronized ${outdated.length} workspace manifest${outdated.length === 1 ? '' : 's'} to ${version}.`,
);
