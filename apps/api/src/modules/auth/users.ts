import { MIN_PASSWORD_LENGTH } from '@myfood/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { AppError } from '../../errors.js';
import { households, sessions, users } from '../../db/schema/index.js';
import { hashPassword } from './password.js';

export interface CreateUserInput {
  email: string;
  password: string;
  displayName?: string;
  /** vorhandener Haushalt; sonst wird ein neuer mit `householdName` angelegt */
  householdId?: string;
  householdName?: string;
  role?: 'owner' | 'member' | 'viewer';
}

/** Legt einen Benutzer an (und bei Bedarf den Haushalt). Wird vom CLI und von Tests genutzt. */
export async function createUser(db: Db, input: CreateUserInput) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Die E-Mail-Adresse ist ungültig.');
  }
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`,
    );
  }
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing)
    throw new AppError(409, 'EMAIL_TAKEN', 'Diese E-Mail-Adresse ist bereits vergeben.');

  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    let householdId = input.householdId;
    if (!householdId) {
      const [h] = await tx
        .insert(households)
        .values({ name: input.householdName?.trim() || 'Mein Haushalt' })
        .returning({ id: households.id });
      householdId = h!.id;
    }
    const [user] = await tx
      .insert(users)
      .values({
        householdId,
        email,
        passwordHash,
        displayName: input.displayName?.trim() || null,
        role: input.role ?? 'owner',
      })
      .returning({ id: users.id, email: users.email, householdId: users.householdId });
    return user!;
  });
}

/**
 * Notbremse und Bootstrap in einem: Setzt das Passwort eines vorhandenen Benutzers neu und
 * beendet alle seine Sitzungen. Gibt false zurück, wenn es die E-Mail-Adresse nicht gibt.
 */
export async function resetPassword(
  db: Db,
  emailInput: string,
  password: string,
): Promise<boolean> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`,
    );
  }
  const email = emailInput.trim().toLowerCase();
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!user) return false;
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
  });
  return true;
}
