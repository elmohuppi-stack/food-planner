import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/*',
      {
        test: {
          name: 'api',
          root: 'apps/api',
          include: ['test/**/*.test.ts'],
          exclude: ['test/db/**'],
        },
      },
      {
        test: { name: 'web', root: 'apps/web', include: ['test/**/*.test.ts'] },
      },
      {
        // Braucht eine laufende Postgres-Instanz (pnpm db:up)
        test: {
          name: 'api-db',
          root: 'apps/api',
          include: ['test/db/**/*.test.ts'],
          globalSetup: ['./test/db/global-setup.ts'],
          fileParallelism: false,
          testTimeout: 15_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/calc/src/**/*.ts'],
      exclude: ['packages/calc/src/index.ts', 'packages/calc/src/types.ts'],
      // Plan Kap. 6.4: Rechenlogik ≥ 95 % Zeilenabdeckung
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 90 },
    },
  },
});
