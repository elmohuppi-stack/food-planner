import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { households, users } from '../../src/db/schema/index.js';
import { accountsSpecSchema, seedAccounts } from '../../src/modules/auth/seed-accounts.js';
import { verifyPassword } from '../../src/modules/auth/password.js';
import { openTestDb } from './test-db.js';

const { db, sql: pg } = openTestDb();

const spec = accountsSpecSchema.parse({
  household: 'Familie Test',
  users: [
    { email: 'Anna@example.test', name: 'Anna', role: 'owner' },
    { email: 'ben@example.test', name: 'Ben' },
  ],
});

beforeEach(async () => {
  await db.execute(sql`truncate table households, foods cascade`);
});
afterAll(async () => {
  await pg.end();
});

describe('accountsSpecSchema', () => {
  it('lehnt Passwort-Felder ab', () => {
    const r = accountsSpecSchema.safeParse({
      household: 'X',
      users: [{ email: 'a@example.test', role: 'owner', password: 'geheim12345' }],
    });
    expect(r.success).toBe(false);
  });

  it('verlangt mindestens einen Owner und keine doppelten Adressen', () => {
    expect(
      accountsSpecSchema.safeParse({
        household: 'X',
        users: [{ email: 'a@example.test', role: 'member' }],
      }).success,
    ).toBe(false);
    expect(
      accountsSpecSchema.safeParse({
        household: 'X',
        users: [
          { email: 'a@example.test', role: 'owner' },
          { email: 'A@example.test', role: 'member' },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('seedAccounts', () => {
  it('legt Haushalt und Konten an, Rolle member als Standard', async () => {
    const asked: string[] = [];
    const results = await seedAccounts(db, spec, async (email) => {
      asked.push(email);
      return 'familien-passwort';
    });

    expect(asked).toEqual(['anna@example.test', 'ben@example.test']);
    expect(results.map((r) => r.status)).toEqual(['angelegt', 'angelegt']);

    const rows = await db.select().from(users);
    expect(rows).toHaveLength(2);
    expect(rows.every((u) => u.householdId === rows[0]!.householdId)).toBe(true);
    const ben = rows.find((u) => u.email === 'ben@example.test')!;
    expect(ben.role).toBe('member');
    expect(await verifyPassword(rows[0]!.passwordHash, 'familien-passwort')).toBe(true);

    const [h] = await db.select().from(households).where(eq(households.name, 'Familie Test'));
    expect(h).toBeDefined();
  });

  it('ist idempotent: vorhandene Konten werden nicht angefasst und nicht erneut abgefragt', async () => {
    await seedAccounts(db, spec, async () => 'erstes-passwort');
    const [before] = await db
      .select({ hash: users.passwordHash })
      .from(users)
      .where(eq(users.email, 'anna@example.test'));

    const asked: string[] = [];
    const results = await seedAccounts(db, spec, async (email) => {
      asked.push(email);
      return 'anderes-passwort';
    });

    expect(asked).toEqual([]);
    expect(results.map((r) => r.status)).toEqual(['vorhanden', 'vorhanden']);
    const [after] = await db
      .select({ hash: users.passwordHash })
      .from(users)
      .where(eq(users.email, 'anna@example.test'));
    expect(after!.hash).toBe(before!.hash);
    expect(await db.select().from(households)).toHaveLength(1);
  });

  it('fragt alle Passwörter vor dem ersten Schreibvorgang ab', async () => {
    let calls = 0;
    await expect(
      seedAccounts(db, spec, async () => {
        calls++;
        if (calls === 2) throw new Error('Abbruch');
        return 'passwort-lang-genug';
      }),
    ).rejects.toThrow('Abbruch');
    expect(await db.select().from(users)).toHaveLength(0);
    expect(await db.select().from(households)).toHaveLength(0);
  });
});
