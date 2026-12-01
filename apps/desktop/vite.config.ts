import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  base: './',
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist/renderer', emptyOutDir: true },
});
