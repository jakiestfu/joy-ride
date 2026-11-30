import { defineConfig } from 'vitest/config';
import config from './vitest.config.ts';

// Distribution checks run after building, never against stale/missing output in the unit suite.
export default defineConfig({
  ...config,
  test: { ...config.test, include: ['tests/**/*.build-test.mjs'] },
});
