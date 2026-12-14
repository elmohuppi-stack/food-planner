/** Bereitet die Datenbank für den E2E-Test vor (siehe e2e/global-setup.ts). Nur für Datenbanken, die auf _e2e enden. */
import { eq } from 'drizzle-orm';
import { createDb } from '../db/client.js';
import { migrateAndSeed } from '../db/migrate.js';
import { foods, households } from '../db/schema/index.js';
import { createUser } from '../modules/auth/users.js';
import { importStarterFoods } from '../modules/food-data/import.js';

const url = process.env.DATABASE_URL!;
const password = process.env.MYFOOD_PASSWORD!;
const name = new URL(url).pathname.slice(1);
if (!/_e2e$/.test(name)) throw new Error(`Sicherheitsabbruch: „${name}“ ist keine E2E-Datenbank.`);

// Datenbank neu anlegen
const adminUrl = new URL(url);
adminUrl.pathname = '/postgres';
const admin = createDb(adminUrl.toString(), { max: 1 });
await admin.sql.unsafe(`drop database if exists "${name}" with (force)`);
await admin.sql.unsafe(`create database "${name}"`);
await admin.sql.end();

await migrateAndSeed(url);
const { db, sql } = createDb(url, { max: 1 });
await importStarterFoods(db);

// Referenzpreise (Cent pro kg bzw. l), damit Kosten berechenbar sind
const prices: Record<string, number> = {
  Magerquark: 220,
  Olivenöl: 1100,
  Zwiebel: 150,
  Spaghetti: 180,
  Tomate: 300,
  Hähnchenbrust: 1100,
};
for (const [n, cents] of Object.entries(prices)) {
  await db
    .update(foods)
    .set({ referencePriceCentsPerK: String(cents) })
    .where(eq(foods.name, n));
}

const user = await createUser(db, {
  email: 'e2e@example.test',
  password,
  displayName: 'E2E',
  householdName: 'E2E-Haushalt',
});
await db
  .update(households)
  .set({ defaultCostStrategy: 'reference' })
  .where(eq(households.id, user.householdId));
await sql.end();
