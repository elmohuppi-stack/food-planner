import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['packages/*', 'apps/api'],
    coverage: {
      provider: 'v8',
      include: ['packages/calc/src/**/*.ts'],
      exclude: ['packages/calc/src/index.ts', 'packages/calc/src/types.ts'],
      // Plan Kap. 6.4: Rechenlogik ≥ 95 % Zeilenabdeckung
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 90 },
    },
  },
});
