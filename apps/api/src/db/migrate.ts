import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client.js';
import { seedReferenceData } from './seed.js';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('./migrations', import.meta.url));

/** Wendet alle Migrationen an und legt die Stammdaten an. */
export async function migrateAndSeed(url: string): Promise<void> {
  const { db, sql } = createDb(url, { max: 1 });
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    await seedReferenceData(db);
  } finally {
    await sql.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL ist nicht gesetzt (siehe .env.example).');
    process.exit(1);
  }
  migrateAndSeed(url)
    .then(() => console.log('Migrationen angewendet, Stammdaten angelegt.'))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
