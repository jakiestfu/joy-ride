import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      '**/.next/**',
      'apps/site/out/**',
      'apps/site/next-env.d.ts',
      'packages/*/dist/**',
      'packages/*/lib/**',
      'apps/*/dist/**',
      'node_modules/**',
      'coverage/**',
      'packages/engine/src/vendor/**',
      'apps/extension/.wxt/**',
      'apps/extension/.output/**',
      'apps/desktop/dist/**',
      'apps/desktop/release/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      'packages/*/src/**/*.{ts,tsx}',
      'apps/site/src/**/*.{ts,tsx}',
      'apps/vehicle-editor/src/**/*.{ts,tsx}',
      'apps/extension/entrypoints/**/*.{ts,tsx}',
      'apps/extension/*.ts',
      'apps/desktop/src/**/*.{ts,tsx,cts}',
      'apps/desktop/*.ts',
      'scripts/**/*.{ts,tsx}',
      'packages/*/scripts/**/*.ts',
      'tests/**/*.{mjs,ts,tsx}',
      'vitest*.config.ts',
      'apps/site/*.ts',
      'apps/vehicle-editor/*.ts',
    ],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    files: [
      'packages/*/src/**/*.{ts,tsx}',
      'apps/site/src/**/*.{ts,tsx}',
      'apps/vehicle-editor/src/**/*.{ts,tsx}',
    ],
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': 'off',
    },
  },
  prettier,
);
