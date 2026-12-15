import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 20000,
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**'],
  },
});
