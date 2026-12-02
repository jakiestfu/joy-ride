import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { esmExternalRequirePlugin } from 'rolldown/plugins';
import { brotliChunkBudget } from '../../scripts/build-chunks.ts';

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
    // Both direct browsers and host bundlers use native ESM chunk URLs.
    modulePreload: false,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input:
        mode === 'package'
          ? {
              react: 'src/react.tsx',
            }
          : {
              index: 'src/index.tsx',
              embed: 'src/startup/browser-entry.ts',
              bookmarklet: 'src/startup/bookmarklet.ts',
            },
      output: {
        codeSplitting: {
          groups: [
            // Public helpers keep their pure dependency graphs when a host rebundles them.
            {
              name: 'definitions',
              test: /packages[\\/]engine[\\/]src[\\/]authoring[\\/]config[\\/]definitions\.ts$/,
              priority: 200,
              entriesAware: true,
            },
            {
              name: 'configuration',
              test: /packages[\\/]embed[\\/]src[\\/]configuration[\\/]/,
              priority: 190,
              entriesAware: true,
            },
            {
              name: 'vehicle-catalog',
              test: /packages[\\/]engine[\\/]src[\\/]vehicle[\\/](?:catalog|tools)\.ts$/,
              priority: 180,
              entriesAware: true,
            },
            {
              name: 'controls',
              test: /packages[\\/](?:engine)[\\/]src[\\/](?:input[\\/]keyboard|rendering[\\/]scene[\\/]page-layers)\.ts$/,
              priority: 170,
              entriesAware: true,
            },
            {
              name: 'react-vendor',
              test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
              priority: 100,
              entriesAware: true,
            },
            {
              name: 'runtime',
              test: /packages[\\/](?:engine|browser)[\\/]src[\\/]/,
              // Keep the React-free runtime separate from presentation and its dependencies.
              entriesAware: true,
            },
          ],
        },
        entryFileNames: '[name].js',
        chunkFileNames:
          mode === 'package' ? 'npm-chunks/[name]-[hash].js' : 'embed-chunks/[name]-[hash].js',
        assetFileNames: 'embed-assets/[name]-[hash][extname]',
      },
    },
  },
}));
