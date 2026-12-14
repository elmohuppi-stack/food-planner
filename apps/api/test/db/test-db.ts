import { createDb } from '../../src/db/client.js';

const DEFAULT_URL = 'postgres://myfood:change-me-dev-only@localhost:5432/myfood';

function loadDotEnv() {
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url));
  } catch {
    // keine .env: Standardwerte aus .env.example gelten
  }
}

/** Test-Datenbank: eigene Datenbank „<name>_test“ auf demselben Server wie die Entwicklungs-DB. */
export function testDatabaseUrls() {
  loadDotEnv();
  const base = new URL(process.env.DATABASE_URL ?? DEFAULT_URL);
  const dbName = `${base.pathname.slice(1)}_test`;
  const test = new URL(base);
  test.pathname = `/${dbName}`;
  const admin = new URL(base);
  admin.pathname = '/postgres';
  return {
    testUrl: process.env.TEST_DATABASE_URL ?? test.toString(),
    adminUrl: admin.toString(),
    dbName,
  };
}

export function openTestDb() {
  return createDb(testDatabaseUrls().testUrl, { max: 2 });
}
