import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const root = fileURLToPath(new URL('./', import.meta.url));

// Only browser tests use this server. The Next.js site has its own dev process.
export default defineConfig({
  root,
  appType: 'mpa',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'browser-fixture-identity',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] !== '/__joyride_fixtures') return next();
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify({ root }));
        });
      },
    },
  ],
  css: { postcss: { plugins: [] } },
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
});
