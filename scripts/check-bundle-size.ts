import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = new URL('../dist/', import.meta.url);
const budgets = {
  embedJavaScript: 900_000,
  embedNonAudio: 1_750_000,
  audioAssets: 200_000,
  siteChunk: 700_000,
  initialPageJavaScript: 365_610,
};
const gzipSize = async (path: string | URL) => gzipSync(await readFile(path)).byteLength;
const embedFiles = (await readdir(dist, { recursive: true })).filter(
  (file) =>
    file === 'embed.js' ||
    file === 'index.js' ||
    file.startsWith('embed-assets/') ||
    file.startsWith('embed-chunks/'),
);
const transferSize = async (file: string) => {
  const bytes = await readFile(join(fileURLToPath(dist), file));
  return /\.(?:js|css|svg)$/.test(file) ? gzipSync(bytes).byteLength : bytes.byteLength;
};
const audioFiles = embedFiles.filter((file) => file.endsWith('.opus'));
if (!audioFiles.length) throw new Error('The embed build must emit audio as separate Opus assets');
for (const file of embedFiles.filter((file) => file.endsWith('.js'))) {
  const source = await readFile(join(fileURLToPath(dist), file), 'utf8');
  if (/data:audio\/[^;]+;base64,/i.test(source))
    throw new Error(`Audio is inlined in ${file}; emit a file URL instead`);
}
const nonAudioFiles = embedFiles.filter((file) => !file.endsWith('.opus'));
const embedNonAudio = (await Promise.all(nonAudioFiles.map(transferSize))).reduce(
  (sum, bytes) => sum + bytes,
  0,
);
const audioAssets = (await Promise.all(audioFiles.map(transferSize))).reduce(
  (sum, bytes) => sum + bytes,
  0,
);
const embedJavaScript = (
  await Promise.all(embedFiles.filter((file) => file.endsWith('.js')).map(transferSize))
).reduce((sum, bytes) => sum + bytes, 0);
const chunks = (await readdir(new URL('_next/static/', dist), { recursive: true })).filter((file) =>
  file.endsWith('.js'),
);
for (const file of chunks) {
  const source = await readFile(new URL(`_next/static/${file}`, dist), 'utf8');
  if (/data:audio\/[^;]+;base64,/i.test(source))
    throw new Error(`Audio is inlined in site chunk ${file}; emit a file URL instead`);
}
const chunkSizes = await Promise.all(
  chunks.map(async (file) => ({
    file,
    bytes: await gzipSize(new URL(`_next/static/${file}`, dist)),
  })),
);
const largestChunk = chunkSizes.sort((a, b) => b.bytes - a.bytes)[0];
if (!largestChunk) throw new Error('The site build has no JavaScript chunks');
const homepage = await readFile(new URL('index.html', dist), 'utf8');
const initialScripts = [
  ...new Set(
    [...homepage.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)]
      .map((match) => match[1].match(/\/_next\/static\/[^"?]+/)?.[0])
      .filter((file): file is string => !!file),
  ),
];
if (!initialScripts.length) throw new Error('The homepage has no initial JavaScript files');
const initialPageJavaScript = (
  await Promise.all(initialScripts.map((file) => gzipSize(new URL(file.slice(1), dist))))
).reduce((sum, bytes) => sum + bytes, 0);

for (const [name, bytes, budget] of [
  ['embed JavaScript', embedJavaScript, budgets.embedJavaScript],
  ['embed non-audio distribution', embedNonAudio, budgets.embedNonAudio],
  ['async audio assets', audioAssets, budgets.audioAssets],
  [largestChunk.file, largestChunk.bytes, budgets.siteChunk],
  ['initial homepage JavaScript', initialPageJavaScript, budgets.initialPageJavaScript],
] as const) {
  console.log(
    `${name}: ${(bytes / 1000).toFixed(0)} KB gzip / ${(budget / 1000).toFixed(0)} KB budget`,
  );
  if (bytes > budget) process.exitCode = 1;
}
