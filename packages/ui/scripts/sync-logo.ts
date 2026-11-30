import { readFile, writeFile } from 'node:fs/promises';
import { URL } from 'node:url';
import process from 'node:process';

// The SVG is the sole editable logo. Canvas/Node share this generated, tree-shakable data.
const svg = await readFile(new URL('../assets/joy-ride-logo.svg', import.meta.url), 'utf8');
const viewBox = svg.match(/\bviewBox="([^"]+)"/)?.[1];
const paths = new Map<string, string>();
for (const [, attributes] of svg.matchAll(/<path\b([^>]+)\/>/g)) {
  const name = attributes.match(/\bdata-part="([^"]+)"/)?.[1];
  const path = attributes.match(/\bd="([^"]+)"/)?.[1];
  if (!name || !path) throw new Error('Every canonical logo path needs a name and geometry.');
  paths.set(name, path);
}
const wordmarkPath = paths.get('wordmark');
const crownPath = paths.get('crown');
if (!viewBox || !wordmarkPath || !crownPath || paths.size !== 2)
  throw new Error('The canonical logo must contain a viewBox, wordmark and crown.');
const data = { viewBox, wordmarkPath, crownPath };
const code =
  '// Generated from assets/joy-ride-logo.svg by scripts/sync-logo.ts. Edit the SVG, then regenerate.\n' +
  `export default ${JSON.stringify(data)} as const;\n`;
const target = new URL('../src/brand/logo-art.ts', import.meta.url);
if (process.argv.includes('--check')) {
  const actual = await readFile(target, 'utf8');
  // Formatting is independent of the canonical values.
  for (const value of Object.values(data))
    if (!actual.includes(JSON.stringify(value)) && !actual.includes("'" + value + "'"))
      throw new Error('Logo data is stale; run pnpm --filter @joy-ride/ui logo.');
} else await writeFile(target, code);
