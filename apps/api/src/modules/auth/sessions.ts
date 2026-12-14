import { createHmac, randomBytes } from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { households, sessions, users } from '../../db/schema/index.js';

export interface AuthContext {
  sessionId: string;
  user: {
    id: string;
    email: string;
    displayName: string | null;
    role: 'owner' | 'member' | 'viewer';
  };
  household: { id: string; name: string; defaultCostStrategy: string };
}

/** Gespeichert wird nur der HMAC des Tokens; ein Datenbankleck liefert keine nutzbaren Sitzungen. */
export function hashToken(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('hex');
}

export async function createSession(db: Db, userId: string, secret: string, ttlDays: number) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
  await db.insert(sessions).values({ userId, tokenHash: hashToken(token, secret), expiresAt });
  return { token, expiresAt };
}

export async function findSession(
  db: Db,
  token: string,
  secret: string,
): Promise<AuthContext | null> {
  const [row] = await db
    .select({
      sessionId: sessions.id,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      householdId: households.id,
      householdName: households.name,
      defaultCostStrategy: households.defaultCostStrategy,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(households, eq(households.id, users.householdId))
    .where(
      and(eq(sessions.tokenHash, hashToken(token, secret)), gt(sessions.expiresAt, new Date())),
    );
  if (!row) return null;
  return {
    sessionId: row.sessionId,
    user: {
      id: row.userId,
      email: row.email,
      displayName: row.displayName,
      role: row.role as AuthContext['user']['role'],
    },
    household: {
      id: row.householdId,
      name: row.householdName,
      defaultCostStrategy: row.defaultCostStrategy,
    },
  };
}

export async function deleteSessionByToken(db: Db, token: string, secret: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token, secret)));
}

export async function deleteExpiredSessions(db: Db) {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}
