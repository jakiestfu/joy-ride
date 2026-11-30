import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { brotliChunkBudget, runtimeCodeSplitting } from '../../scripts/build-chunks.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), brotliChunkBudget()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        index: 'src/index.tsx',
        embed: 'src/startup/browser-entry.ts',
        bookmarklet: 'src/startup/bookmarklet.ts',
      },
      output: {
        codeSplitting: runtimeCodeSplitting,
        entryFileNames: '[name].js',
        chunkFileNames: 'embed-chunks/[name]-[hash].js',
        assetFileNames: 'embed-assets/[name]-[hash][extname]',
      },
    },
  },
});
