import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    include: ['tests/**/*.test.{mjs,ts,tsx}'],
    environment: 'node',
    css: { include: [/\.css(?:\?|$)/] },
    pool: 'forks',
    isolate: true,
    // Native Canvas, audio shims, and CPU regression gates should not compete for a core.
    fileParallelism: false,
    restoreMocks: true,
    unstubGlobals: true,
    testTimeout: 120_000,
    hookTimeout: 30_000,
    silent: 'passed-only',
  },
});
