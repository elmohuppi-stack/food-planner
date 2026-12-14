import { randomBytes } from 'node:crypto';
import { defineConfig } from '@playwright/test';

// Eigene Datenbank, eigene Ports und ein zufälliges Passwort pro Lauf: der Test berührt weder die
// Entwicklungsdaten noch läuft ein Passwort durch Repository oder Kommandozeile.
const API_PORT = 3100;
const WEB_PORT = 5190;
process.env.E2E_PASSWORD ??= randomBytes(12).toString('hex');
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://myfood:change-me-dev-only@localhost:5432/myfood_e2e';
process.env.E2E_DATABASE_URL = DATABASE_URL;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // Das installierte Chrome nutzen, damit kein Browser-Download nötig ist (CI: PLAYWRIGHT_CHANNEL leer lassen und installieren)
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome',
    trace: 'retain-on-failure',
    locale: 'de-DE',
  },
  webServer: [
    {
      command: 'pnpm --filter @myfood/api exec tsx src/server.ts',
      url: `http://127.0.0.1:${API_PORT}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: 'production',
        API_PORT: String(API_PORT),
        API_HOST: '127.0.0.1',
        DATABASE_URL,
        SESSION_SECRET: randomBytes(32).toString('hex'),
        UPLOAD_DIR: './data/e2e-uploads',
        LOG_LEVEL: 'warn',
        ALLOWED_ORIGINS: `http://localhost:${WEB_PORT}`,
      },
    },
    {
      command: `pnpm --filter @myfood/web exec vite dev --port ${WEB_PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
