import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: { include: ['src/**/*.ts'], exclude: ['src/types.ts', 'src/index.ts'], thresholds: { branches: 95, lines: 95 } },
  },
});
