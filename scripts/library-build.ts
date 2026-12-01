import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { esmExternalRequirePlugin } from 'rolldown/plugins';
import { brotliChunkBudget } from './build-chunks.ts';

/** Compile library-owned assets once; application frameworks consume normal ESM. */
export const libraryBuild = (configUrl: string): UserConfig => {
  const root = new URL('.', configUrl);
  const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  const dependencies = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies });
  const entries = Object.entries(manifest.exports as Record<string, { source?: string }>)
    .filter(([, target]) => target.source && !target.source.endsWith('.css'))
    .map(([name, target]) => [
      name === '.' ? 'index' : name.slice(2),
      fileURLToPath(new URL(target.source!, root)),
    ]);
  return {
    root: fileURLToPath(root),
    base: './',
    plugins: [
      {
        name: 'library-watch-polling',
        config(config) {
          const polling =
            process.env.JR_POLLING === '1' ||
            ['1', 'true'].includes(process.env.CHOKIDAR_USEPOLLING ?? '');
          if (polling && config.build?.watch) {
            // Vite 8 translates its compatibility Chokidar options into Rolldown's watcher.
            const watch = {
              watcher: { usePolling: true, pollInterval: 500 },
              chokidar: { usePolling: true, interval: 500 },
            };
            return { build: { watch } };
          }
        },
      },
      react(),
      tailwindcss(),
      esmExternalRequirePlugin({ external: [/^react(?:-dom)?(?:\/|$)/] }),
      brotliChunkBudget(),
    ],
    resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      lib: { entry: Object.fromEntries(entries), formats: ['es'], cssFileName: 'styles' },
      outDir: 'lib',
      emptyOutDir: true,
      assetsInlineLimit: 0,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: {
        preserveEntrySignatures: 'strict',
        external: (id) =>
          dependencies.some((dependency) => id === dependency || id.startsWith(`${dependency}/`)),
        input: Object.fromEntries(entries),
        output: {
          codeSplitting: true,
          entryFileNames: '[name].js',
          chunkFileNames: 'chunks/[name]-[hash].js',
          assetFileNames: (asset) =>
            asset.names.some((name) => name.endsWith('.css'))
              ? 'styles.css'
              : 'assets/[name]-[hash][extname]',
        },
      },
    },
  };
};
