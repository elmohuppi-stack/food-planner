import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDb } from '../db/client.js';
import { accountsSpecSchema, seedAccounts } from '../modules/auth/seed-accounts.js';
import { askPassword } from './prompt-password.js';

const USAGE = `Familienkonten aus einer Datei anlegen

  pnpm --filter @myfood/api seed-accounts --file <konten.json> [--dry-run]

Die Datei enthält Haushalt und Mitglieder, KEINE Passwörter. Vorlage: seed/accounts.example.json.
Die Passwörter werden für jedes NEUE Konto verdeckt abgefragt. Vorhandene Konten bleiben unverändert.
--dry-run zeigt nur, was passieren würde, und fragt keine Passwörter ab.`;

async function main() {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || !values.file) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 1);
  }

  const parsed = accountsSpecSchema.safeParse(JSON.parse(await readFile(values.file, 'utf8')));
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'Datei'}: ${i.message}`)
      .join('\n');
    throw new Error(`Ungültige Konten-Datei:\n${problems}`);
  }
  const spec = parsed.data;

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL ist nicht gesetzt (siehe .env.example).');
  const { db, sql } = createDb(url, { max: 1 });
  try {
    if (values['dry-run']) {
      console.log(`Haushalt „${spec.household}“, ${spec.users.length} Mitglieder:`);
      for (const u of spec.users) console.log(`  ${u.email.toLowerCase()} (${u.role})`);
      console.log('Trockenlauf: nichts angelegt, keine Passwörter abgefragt.');
      return;
    }
    const results = await seedAccounts(db, spec, (email) => askPassword(`Passwort für ${email}`));
    for (const r of results)
      console.log(`${r.status === 'angelegt' ? '+' : '='} ${r.email} (${r.status})`);
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
