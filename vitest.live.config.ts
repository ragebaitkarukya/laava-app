import { defineConfig } from 'vitest/config';

// Checks that talk to the real models through the local proxy (tests/live). Run on purpose, never in the unit run.
export default defineConfig({
  test: {
    include: ['tests/live/**/*.live.ts'],
    globals: true,
    testTimeout: 90000,
    fileParallelism: false,
  },
});
