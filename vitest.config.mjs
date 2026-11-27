import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.mjs', 'tests/api/**/*.test.mjs'],
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
