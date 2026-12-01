import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { esmExternalRequirePlugin } from 'rolldown/plugins';
import { brotliChunkBudget, runtimeCodeSplitting } from '../../scripts/build-chunks.ts';

export default defineConfig(({ mode }): UserConfig => ({
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  plugins: [
    react(),
    tailwindcss(),
    // CommonJS UI dependencies must import the host React runtime through ESM too.
    mode === 'package' && esmExternalRequirePlugin({ external: [/^react(?:-dom)?(?:\/|$)/] }),
    brotliChunkBudget(),
  ],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: mode !== 'package',
    assetsInlineLimit: 0,
    // Host bundlers own npm chunk URLs. Vite's relative preload links resolve to
    // file://ROOT module URLs in Turbopack development builds.
    modulePreload: mode === 'package' ? false : undefined,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input:
        mode === 'package'
          ? {
              npm: 'src/index.tsx',
              'npm-embed': 'src/startup/browser-entry.ts',
              'npm-bookmarklet': 'src/startup/bookmarklet.ts',
            }
          : {
              index: 'src/index.tsx',
              embed: 'src/startup/browser-entry.ts',
              bookmarklet: 'src/startup/bookmarklet.ts',
            },
      output: {
        codeSplitting: mode === 'package' ? true : runtimeCodeSplitting,
        entryFileNames: '[name].js',
        chunkFileNames:
          mode === 'package' ? 'npm-chunks/[name]-[hash].js' : 'embed-chunks/[name]-[hash].js',
        assetFileNames: 'embed-assets/[name]-[hash][extname]',
      },
    },
  },
}));
