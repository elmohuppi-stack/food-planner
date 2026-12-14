import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { households, sessions, users } from '../../src/db/schema/index.js';
import { createUser, resetPassword } from '../../src/modules/auth/users.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
const PASSWORD = 'correct horse battery';
const EMAIL = 'familie@example.test';

const apps: FastifyInstance[] = [];
async function app(env: Record<string, string> = {}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrls().testUrl,
    SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
    ...env,
  });
  const instance = await buildApp({ config, db });
  apps.push(instance);
  return instance;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});
afterAll(async () => {
  await pg.end();
});
beforeEach(async () => {
  await db.execute(sql`truncate table households, foods cascade`);
  await createUser(db, {
    email: EMAIL,
    password: PASSWORD,
    displayName: 'Familie',
    householdName: 'Haushalt Test',
  });
});

const login = (
  a: FastifyInstance,
  email = EMAIL,
  password = PASSWORD,
  headers: Record<string, string> = {},
) => a.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password }, headers });

const sessionCookie = (res: LightMyRequestResponse) =>
  res.cookies.find((c) => c.name === SESSION_COOKIE);

describe('POST /auth/login', () => {
  it('meldet an, setzt ein sicheres Cookie und liefert Benutzer und Haushalt', async () => {
    const res = await login(await app());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      user: { email: EMAIL, displayName: 'Familie', role: 'owner' },
      household: { name: 'Haushalt Test', defaultCostStrategy: 'last_purchase' },
    });
    const cookie = sessionCookie(res);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(cookie?.value.length).toBeGreaterThanOrEqual(40);
    expect(cookie?.expires).toBeInstanceOf(Date);
  });

  it('das Cookie ist in Produktion zusätzlich secure', async () => {
    const res = await login(await app({ NODE_ENV: 'production', LOG_LEVEL: 'silent' }));
    expect(sessionCookie(res)?.secure).toBe(true);
  });

  it('akzeptiert die E-Mail unabhängig von Groß- und Kleinschreibung', async () => {
    const res = await login(await app(), '  Familie@Example.TEST ');
    expect(res.statusCode).toBe(200);
  });

  it('speichert nur einen Hash des Tokens in der Datenbank', async () => {
    const res = await login(await app());
    const token = sessionCookie(res)!.value;
    const rows = await db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toBe(token);
    expect(rows[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('falsches Passwort und unbekannte E-Mail geben dieselbe Antwort', async () => {
    const a = await app();
    const wrong = await login(a, EMAIL, 'falsches passwort!!');
    const unknown = await login(a, 'niemand@example.test', PASSWORD);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
    expect(wrong.json().error.code).toBe('INVALID_CREDENTIALS');
    expect(sessionCookie(wrong)).toBeUndefined();
  });

  it('ungültige Eingaben ergeben 400 mit Details', async () => {
    const res = await (
      await app()
    ).inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'keine-mail' } });
    expect(res.statusCode).toBe(400);
    const { error } = res.json();
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      'email',
      'password',
    ]);
  });

  it('begrenzt die Anmeldeversuche (Rate-Limit) und antwortet im Fehlerformat', async () => {
    const a = await app({ LOGIN_RATE_LIMIT_MAX: '3' });
    for (let i = 0; i < 3; i++)
      expect((await login(a, EMAIL, 'falsch-falsch-falsch')).statusCode).toBe(401);
    const blocked = await login(a);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Zu viele Anfragen. Bitte später erneut versuchen.' },
    });
    expect(blocked.headers['retry-after']).toBeDefined();
  });
});

describe('GET /auth/me und Schutz der Routen', () => {
  it('ohne Cookie: 401 im Fehlerformat', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: { code: 'UNAUTHENTICATED', message: 'Bitte anmelden.' } });
  });

  it('mit gültigem Cookie liefert die Sitzung den Benutzer', async () => {
    const a = await app();
    const token = sessionCookie(await login(a))!.value;
    const res = await a.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE]: token },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.email).toBe(EMAIL);
  });

  it('ein erfundenes Token wird abgelehnt', async () => {
    const res = await (
      await app()
    ).inject({ method: 'GET', url: '/api/v1/auth/me', cookies: { [SESSION_COOKIE]: 'erfunden' } });
    expect(res.statusCode).toBe(401);
  });

  it('abgelaufene Sitzungen werden abgelehnt', async () => {
    const a = await app();
    const token = sessionCookie(await login(a))!.value;
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    const res = await a.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE]: token },
    });
    expect(res.statusCode).toBe(401);
  });

  it('ein Token, das mit anderem Schlüssel gehasht wurde, gilt nicht', async () => {
    const token = sessionCookie(await login(await app()))!.value;
    const other = await app({ SESSION_SECRET: 'ein-ganz-anderes-geheimnis-mit-32-zeichen' });
    const res = await other.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE]: token },
    });
    expect(res.statusCode).toBe(401);
  });

  it('unbekannte Routen bleiben 404, auch ohne Anmeldung', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/gibt-es-nicht' });
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /auth/logout', () => {
  it('beendet die Sitzung serverseitig und löscht das Cookie', async () => {
    const a = await app();
    const token = sessionCookie(await login(a))!.value;
    const out = await a.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      cookies: { [SESSION_COOKIE]: token },
    });
    expect(out.statusCode).toBe(204);
    expect(sessionCookie(out)?.value).toBe('');
    expect(await db.select().from(sessions)).toHaveLength(0);
    const me = await a.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE]: token },
    });
    expect(me.statusCode).toBe(401);
  });

  it('ist idempotent und braucht keine Anmeldung', async () => {
    const res = await (await app()).inject({ method: 'POST', url: '/api/v1/auth/logout' });
    expect(res.statusCode).toBe(204);
  });
});

describe('Origin-Prüfung (CSRF)', () => {
  it('lehnt schreibende Anfragen mit fremder Origin ab', async () => {
    const res = await login(await app(), EMAIL, PASSWORD, {
      origin: 'https://boese.example',
      host: 'myfood.test',
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FORBIDDEN');
    expect(await db.select().from(sessions)).toHaveLength(0);
  });

  it('erlaubt dieselbe Origin, konfigurierte Origins und Anfragen ohne Origin', async () => {
    const a = await app({ ALLOWED_ORIGINS: 'https://myfood.example', LOGIN_RATE_LIMIT_MAX: '50' });
    expect(
      (await login(a, EMAIL, PASSWORD, { origin: 'http://myfood.test', host: 'myfood.test' }))
        .statusCode,
    ).toBe(200);
    expect(
      (await login(a, EMAIL, PASSWORD, { origin: 'https://myfood.example', host: 'intern:3000' }))
        .statusCode,
    ).toBe(200);
    expect((await login(a)).statusCode).toBe(200);
  });

  it('lesende Anfragen werden nicht geprüft', async () => {
    const res = await (
      await app()
    ).inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { origin: 'https://boese.example' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('eine ungültige Origin wird abgelehnt', async () => {
    const res = await login(await app(), EMAIL, PASSWORD, { origin: 'kein-url' });
    expect(res.statusCode).toBe(403);
  });
});

describe('GET /health/ready', () => {
  it('meldet ok, wenn die Datenbank erreichbar ist', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(res.json()).toEqual({ status: 'ok', database: 'ok' });
  });
});

describe('createUser', () => {
  it('speichert ein Argon2id-Passwort-Hash und die E-Mail klein geschrieben', async () => {
    const created = await createUser(db, {
      email: 'Neu@Example.test',
      password: 'ein langes passwort',
      householdName: 'Zweiter',
    });
    const [row] = await db.select().from(users).where(eq(users.id, created.id));
    expect(row?.email).toBe('neu@example.test');
    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row?.passwordHash).not.toContain('ein langes passwort');
  });

  it('legt den Haushalt an oder nutzt einen vorhandenen', async () => {
    const [h] = await db.select().from(households);
    const second = await createUser(db, {
      email: 'zweite@example.test',
      password: 'noch ein langes passwort',
      householdId: h!.id,
      role: 'member',
    });
    expect(second.householdId).toBe(h!.id);
    expect(await db.select().from(households)).toHaveLength(1);
  });

  it('lehnt kurze Passwörter, ungültige und doppelte E-Mail-Adressen ab', async () => {
    await expect(createUser(db, { email: 'a@b.test', password: 'zu kurz' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(
      createUser(db, { email: 'keine-mail', password: 'ein langes passwort' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      createUser(db, { email: EMAIL.toUpperCase(), password: 'ein langes passwort' }),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN', statusCode: 409 });
  });
});

describe('resetPassword', () => {
  it('setzt das Passwort neu und beendet alle Sitzungen', async () => {
    const a = await app();
    const first = await login(a);
    expect(first.statusCode).toBe(200);
    const cookie = sessionCookie(first)!.value;

    expect(await resetPassword(db, EMAIL.toUpperCase(), 'neues passwort lang')).toBe(true);

    expect((await login(a)).statusCode).toBe(401);
    expect((await login(a, EMAIL, 'neues passwort lang')).statusCode).toBe(200);
    const me = await a.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE]: cookie },
    });
    expect(me.statusCode).toBe(401);
  });

  it('meldet unbekannte Adressen und zu kurze Passwörter', async () => {
    expect(await resetPassword(db, 'niemand@example.test', 'ein langes passwort')).toBe(false);
    await expect(resetPassword(db, EMAIL, 'kurz')).rejects.toThrow(/mindestens/);
  });
});
