import postgres from 'postgres';
import { migrateAndSeed } from '../../src/db/migrate.js';
import { testDatabaseUrls } from './test-db.js';

/** Legt die Test-Datenbank an (falls nötig) und wendet alle Migrationen an. */
export default async function setup() {
  const { testUrl, adminUrl, dbName } = testDatabaseUrls();
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    const rows = await admin`select 1 from pg_database where datname = ${dbName}`;
    if (rows.length === 0) await admin.unsafe(`create database "${dbName.replace(/"/g, '')}"`);
  } catch (err) {
    throw new Error('Test-Datenbank nicht erreichbar. Läuft Postgres? (pnpm db:up)', {
      cause: err,
    });
  } finally {
    await admin.end();
  }
  await migrateAndSeed(testUrl);
}
