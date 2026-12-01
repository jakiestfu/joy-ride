import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { brotliCompressSync } from 'node:zlib';

const output = new URL('../apps/site/out/', import.meta.url);
const files = await readdir(new URL('_next/static/', output), { recursive: true });
let largest = { file: '', bytes: 0 };
for (const file of files.filter((file) => file.endsWith('.js'))) {
  const source = await readFile(new URL(`_next/static/${file}`, output));
  const bytes = brotliCompressSync(source).byteLength;
  if (bytes > 230_000) throw new Error(`${file}: ${bytes} bytes Brotli exceeds 230000-byte budget`);
  if (bytes > largest.bytes) largest = { file, bytes };
}
if (!largest.file) throw new Error('Next.js did not emit any JavaScript chunks');
const dist = new URL('../dist/', import.meta.url);
await rm(dist, { recursive: true, force: true });
await cp(output, dist, { recursive: true });
await writeFile(new URL('.nojekyll', dist), '');
console.log(
  `Static site exported to dist; largest chunk ${largest.file}: ${largest.bytes} / 230000 bytes Brotli`,
);
