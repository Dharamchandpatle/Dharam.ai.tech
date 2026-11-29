import { defineConfig } from 'vitest/config';

/** Unit tests for pure web logic (structured data, text helpers). No browser or DOM is needed. */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
