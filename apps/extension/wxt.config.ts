import { defineConfig } from 'wxt';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  imports: false,
  hooks: {
    'config:resolved': ({ config }) => {
      // WXT 0.21 still installs unimport when imports:false; disable its implicit transform too.
      Object.assign(config.imports, { autoImport: false });
    },
  },
  manifest: ({ browser }) => ({
    name: 'Joy Ride',
    description: 'Drive a tiny car through the current page.',
    permissions: ['activeTab', 'scripting'],
    action: { default_title: 'Toggle Joy Ride' },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: { data_collection_permissions: { required: ['none'] } },
          },
        }
      : {}),
  }),
  vite: () => ({
    resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
    plugins: [react(), tailwindcss()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  }),
});
