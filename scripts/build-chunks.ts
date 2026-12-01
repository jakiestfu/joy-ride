import { brotliCompressSync } from 'node:zlib';
import type { Plugin } from 'vite';

// Measure emitted, minified code: bundler maxSize settings use uncompressed sizes.
export const brotliChunkBudget = (): Plugin => ({
  name: 'brotli-chunk-budget',
  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle)
      .filter((file) => file.type === 'chunk')
      .map((chunk) => ({
        file: chunk.fileName,
        bytes: brotliCompressSync(chunk.code).byteLength,
      }))
      .sort((a, b) => b.bytes - a.bytes);
    const budget = 230_000;
    const oversized = chunks.filter((chunk) => chunk.bytes > budget);
    if (oversized.length)
      this.error(
        oversized
          .map(
            (chunk) => `${chunk.file}: ${chunk.bytes} bytes Brotli exceeds ${budget}-byte budget`,
          )
          .join('\n'),
      );
    const largest = chunks[0];
    if (largest)
      this.info(
        `Largest JavaScript chunk: ${largest.file}, ${largest.bytes} / ${budget} bytes Brotli`,
      );
  },
});
