import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { households, users } from '../../db/schema/index.js';
import { createUser } from './users.js';

/**
 * Die Datei mit den Familienkonten. Passwörter stehen bewusst NICHT darin: `.strict()` lehnt
 * unbekannte Felder wie „password“ ab.
 */
export const accountsSpecSchema = z
  .object({
    household: z.string().trim().min(1).max(120),
    users: z
      .array(
        z
          .object({
            email: z.email().max(254),
            name: z.string().trim().min(1).max(80).optional(),
            role: z.enum(['owner', 'member', 'viewer']).default('member'),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict()
  .superRefine((spec, ctx) => {
    const emails = spec.users.map((u) => u.email.toLowerCase());
    if (new Set(emails).size !== emails.length) {
      ctx.addIssue({ code: 'custom', message: 'Eine E-Mail-Adresse kommt doppelt vor.' });
    }
    if (!spec.users.some((u) => u.role === 'owner')) {
      ctx.addIssue({ code: 'custom', message: 'Mindestens ein Mitglied braucht die Rolle owner.' });
    }
  });

export type AccountsSpec = z.infer<typeof accountsSpecSchema>;

export interface SeedResult {
  email: string;
  status: 'angelegt' | 'vorhanden';
}

/**
 * Legt alle Konten eines Haushalts an. Idempotent: vorhandene Adressen bleiben unverändert
 * (ihr Passwort wird nicht angefasst). Passwörter werden für neue Konten VOR dem ersten
 * Schreibvorgang abgefragt, damit ein abgebrochener Lauf nichts halb anlegt.
 */
export async function seedAccounts(
  db: Db,
  spec: AccountsSpec,
  getPassword: (email: string) => Promise<string>,
): Promise<SeedResult[]> {
  const emails = spec.users.map((u) => u.email.toLowerCase());
  const existing = new Map<string, string>();
  for (const e of emails) {
    const [row] = await db
      .select({ householdId: users.householdId })
      .from(users)
      .where(eq(users.email, e));
    if (row) existing.set(e, row.householdId);
  }
  const fresh = spec.users.filter((u) => !existing.has(u.email.toLowerCase()));

  // Erst alle Passwörter einsammeln, dann schreiben
  const passwords = new Map<string, string>();
  for (const u of fresh) {
    const email = u.email.toLowerCase();
    passwords.set(email, await getPassword(email));
  }

  // Haushalt: bestehenden übernehmen, sonst mit dem ersten neuen Konto anlegen
  let householdId = existing.size > 0 ? [...existing.values()][0]! : null;
  if (!householdId) {
    const [h] = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.name, spec.household));
    householdId = h?.id ?? null;
  }

  const results: SeedResult[] = [];
  for (const u of spec.users) {
    const email = u.email.toLowerCase();
    if (existing.has(email)) {
      results.push({ email, status: 'vorhanden' });
      continue;
    }
    const created = await createUser(db, {
      email,
      password: passwords.get(email)!,
      role: u.role,
      ...(u.name ? { displayName: u.name } : {}),
      ...(householdId ? { householdId } : { householdName: spec.household }),
    });
    householdId = created.householdId;
    results.push({ email, status: 'angelegt' });
  }
  return results;
}
