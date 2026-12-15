import { parseArgs } from 'node:util';
import { createDb } from '../db/client.js';
import { createUser, resetPassword } from '../modules/auth/users.js';
import { askPassword } from './prompt-password.js';

const USAGE = `Benutzer anlegen

  pnpm --filter @myfood/api create-user --email <adresse> [--name <anzeigename>]
      [--household <name> | --household-id <uuid>]

Gibt es die E-Mail-Adresse schon, wird stattdessen das Passwort zurückgesetzt und alle Sitzungen
des Benutzers werden beendet (Notbremse bei vergessenem Passwort).

Das Passwort wird verdeckt abgefragt. Für Skripte: Umgebungsvariable MYFOOD_PASSWORD.
Es gehört nie in die Kommandozeile (Shell-Verlauf).`;

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      household: { type: 'string' },
      'household-id': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || !values.email) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL ist nicht gesetzt (siehe .env.example).');

  const password = await askPassword();
  const { db, sql } = createDb(url, { max: 1 });
  try {
    if (await resetPassword(db, values.email, password)) {
      console.log(
        `Passwort von ${values.email.toLowerCase()} zurückgesetzt, alle Sitzungen beendet.`,
      );
      return;
    }
    const user = await createUser(db, {
      email: values.email,
      password,
      ...(values.name ? { displayName: values.name } : {}),
      ...(values.household ? { householdName: values.household } : {}),
      ...(values['household-id'] ? { householdId: values['household-id'] } : {}),
    });
    console.log(`Benutzer ${user.email} angelegt (Haushalt ${user.householdId}).`);
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
