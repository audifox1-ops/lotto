import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'lib/**/__tests__/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
