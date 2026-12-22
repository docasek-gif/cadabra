import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    // The real-kernel tests are CPU-heavy: one file per thread starves them.
    maxWorkers: '50%',
    include: ['tests/unit/**/*.test.ts'],
  },
});
