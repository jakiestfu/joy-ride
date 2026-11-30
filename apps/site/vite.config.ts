import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { brotliChunkBudget, runtimeCodeSplitting } from '../../scripts/build-chunks.ts';

const agentGuide = fileURLToPath(
  new URL('../../packages/ui/src/documentation/agent.md', import.meta.url),
);

const markdownDocs = {
  '/llms.txt': agentGuide,
  '/docs/agent.md': agentGuide,
  '/README.md': fileURLToPath(new URL('../../README.md', import.meta.url)),
  '/docs/api.md': fileURLToPath(
    new URL('../../packages/ui/src/documentation/api.md', import.meta.url),
  ),
};

function publicMarkdownDocs(): Plugin {
  return {
    name: 'public-markdown-docs',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        if (path === '/__joyride_dev') {
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify({ root: server.config.root }));
          return;
        }
        const source = path && markdownDocs[path as keyof typeof markdownDocs];
        if (!source) return next();
        try {
          response.setHeader(
            'Content-Type',
            path === '/llms.txt' ? 'text/plain; charset=utf-8' : 'text/markdown; charset=utf-8',
          );
          response.end(readFileSync(source, 'utf8'));
        } catch (error) {
          next(error);
        }
      });
    },
    generateBundle() {
      for (const [path, source] of Object.entries(markdownDocs)) {
        this.emitFile({ type: 'asset', fileName: path.slice(1), source: readFileSync(source) });
      }
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  plugins: [react(), tailwindcss(), publicMarkdownDocs(), brotliChunkBudget()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: {
    port: 5173,
    strictPort: true,
    hmr: true,
  },
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: { codeSplitting: runtimeCodeSplitting },
      input: {
        main: new URL('./index.html', import.meta.url).pathname,
        learn: new URL('./learn/index.html', import.meta.url).pathname,
        docs: new URL('./docs/index.html', import.meta.url).pathname,
        audio: new URL('./audio/index.html', import.meta.url).pathname,
      },
    },
  },
});
