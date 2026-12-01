import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'editor-identity',
      configureServer(server) {
        server.middlewares.use('/__joyride_editor', (_request, response) => {
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify({ root: fileURLToPath(new URL('.', import.meta.url)) }));
        });
      },
    },
  ],
  server: { port: 5175, strictPort: true },
});
