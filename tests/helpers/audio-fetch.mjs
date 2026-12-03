import { readFile } from 'node:fs/promises';
import { vi } from 'vitest';

/** Serve Vite's development asset URLs in Node without embedding audio bytes in production JS. */
export function installAudioFetch() {
  const originalFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input, options) => {
    if (typeof input !== 'string' || !input.startsWith('/packages/engine/src/assets/audio/'))
      return originalFetch(input, options);
    try {
      const bytes = await readFile(new URL(`../../${input.slice(1)}`, import.meta.url));
      return {
        ok: true,
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };
    } catch (error) {
      if (error.code === 'ENOENT') return { ok: false, status: 404 };
      throw error;
    }
  });
}
