import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import './sync-audio-assets.ts';

const root = new URL('../', import.meta.url);
const publicRoot = new URL('../apps/site/public/', import.meta.url);
const documents = {
  'llms.txt': 'packages/ui/src/documentation/agent.md',
  'docs/agent.md': 'packages/ui/src/documentation/agent.md',
  'docs/api.md': 'packages/ui/src/documentation/api.md',
  'README.md': 'README.md',
};

for (const [destination, source] of Object.entries(documents)) {
  const output = new URL(destination, publicRoot);
  await mkdir(new URL('.', output), { recursive: true });
  await copyFile(new URL(source, root), output);
}
console.log(`Prepared static documentation in ${fileURLToPath(publicRoot)}`);
