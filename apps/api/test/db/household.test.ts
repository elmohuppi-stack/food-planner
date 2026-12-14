import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { createUser } from '../../src/modules/auth/users.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
const PASSWORD = 'correct horse battery';

let app: FastifyInstance;
const cookies: Record<string, { [SESSION_COOKIE]: string }> = {};

async function loginAs(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password: PASSWORD },
  });
  return { [SESSION_COOKIE]: res.cookies.find((c) => c.name === SESSION_COOKIE)!.value };
}

beforeEach(async () => {
  await db.execute(sql`truncate table households, foods cascade`);
  app = await buildApp({
    config: loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrls().testUrl,
      SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
      LOGIN_RATE_LIMIT_MAX: '100',
    }),
    db,
  });
  const owner = await createUser(db, {
    email: 'owner@example.test',
    password: PASSWORD,
    householdName: 'Familie A',
  });
  await createUser(db, {
    email: 'viewer@example.test',
    password: PASSWORD,
    householdId: owner.householdId,
    role: 'viewer',
  });
  await createUser(db, {
    email: 'fremd@example.test',
    password: PASSWORD,
    householdName: 'Familie B',
  });
  cookies.owner = await loginAs('owner@example.test');
  cookies.viewer = await loginAs('viewer@example.test');
  cookies.fremd = await loginAs('fremd@example.test');
});
afterEach(() => app.close());
afterAll(() => pg.end());

const req = (
  who: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
) =>
  app.inject({ method, url: `/api/v1${url}`, cookies: cookies[who], payload: payload as object });

describe('Haushalt', () => {
  it('liefert Name und Kostenstrategie, braucht Anmeldung', async () => {
    const res = await req('owner', 'GET', '/household');
    expect(res.json()).toMatchObject({ name: 'Familie A', defaultCostStrategy: 'last_purchase' });
    expect((await app.inject({ method: 'GET', url: '/api/v1/household' })).statusCode).toBe(401);
  });

  it('Inhaber ändert Name und Strategie; Teilupdates lassen den Rest unberührt', async () => {
    const res = await req('owner', 'PATCH', '/household', { defaultCostStrategy: 'average' });
    expect(res.json()).toMatchObject({ name: 'Familie A', defaultCostStrategy: 'average' });
    const res2 = await req('owner', 'PATCH', '/household', { name: '  Huppis  ' });
    expect(res2.json()).toMatchObject({ name: 'Huppis', defaultCostStrategy: 'average' });
    expect((await req('owner', 'GET', '/household')).json().name).toBe('Huppis');
  });

  it('lehnt leere und ungültige Änderungen ab', async () => {
    expect((await req('owner', 'PATCH', '/household', {})).statusCode).toBe(400);
    expect(
      (await req('owner', 'PATCH', '/household', { defaultCostStrategy: 'geschenkt' })).statusCode,
    ).toBe(400);
    expect((await req('owner', 'PATCH', '/household', { name: '   ' })).statusCode).toBe(400);
  });

  it('Betrachter dürfen lesen, aber nicht ändern', async () => {
    expect((await req('viewer', 'GET', '/household')).statusCode).toBe(200);
    const res = await req('viewer', 'PATCH', '/household', { name: 'X' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FORBIDDEN');
  });
});

describe('Mitglieder', () => {
  const add = (name: string, portionFactor?: number, who = 'owner') =>
    req(who, 'POST', '/household/members', { name, portionFactor });

  it('legt Mitglieder mit Standardfaktor 1 und fortlaufender Reihenfolge an', async () => {
    const a = await add('Elmar');
    expect(a.statusCode).toBe(201);
    expect(a.json()).toMatchObject({ name: 'Elmar', portionFactor: 1, sortOrder: 0, active: true });
    expect((await add('Kind', 0.6)).json()).toMatchObject({ portionFactor: 0.6, sortOrder: 1 });
  });

  it('summiert Faktoren aktiver Mitglieder exakt (SDD: 1,0+1,0+0,8+0,6+0,5 = 3,9)', async () => {
    for (const [n, f] of [
      ['A', 1],
      ['B', 1],
      ['C', 0.8],
      ['D', 0.6],
      ['E', 0.5],
    ] as const)
      await add(n, f);
    const list = (await req('owner', 'GET', '/household/members')).json();
    expect(list.members.map((m: { name: string }) => m.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(list.totalPortions).toBe(3.9);
  });

  it('inaktive Mitglieder zählen nicht in die Portionssumme', async () => {
    await add('A', 1);
    const b = (await add('B', 0.5)).json();
    await req('owner', 'PATCH', `/household/members/${b.id}`, { active: false });
    const list = (await req('owner', 'GET', '/household/members')).json();
    expect(list.members).toHaveLength(2);
    expect(list.totalPortions).toBe(1);
  });

  it('ändert Mitglieder teilweise', async () => {
    const m = (await add('Oma', 0.8)).json();
    const res = await req('owner', 'PATCH', `/household/members/${m.id}`, {
      portionFactor: 0.75,
      name: 'Oma Else',
    });
    expect(res.json()).toMatchObject({ name: 'Oma Else', portionFactor: 0.75, active: true });
  });

  it('prüft Eingaben: Faktor-Grenzen, leerer Name, leeres Update', async () => {
    expect((await add('X', 0)).statusCode).toBe(400);
    expect((await add('X', 5)).statusCode).toBe(400);
    expect((await add('   ')).statusCode).toBe(400);
    const m = (await add('Y')).json();
    expect((await req('owner', 'PATCH', `/household/members/${m.id}`, {})).statusCode).toBe(400);
    expect(
      (await req('owner', 'PATCH', `/household/members/${m.id}`, { portionFactor: -1 })).statusCode,
    ).toBe(400);
  });

  it('löscht Mitglieder; ein zweites Löschen ergibt 404', async () => {
    const m = (await add('Z')).json();
    expect((await req('owner', 'DELETE', `/household/members/${m.id}`)).statusCode).toBe(204);
    expect((await req('owner', 'DELETE', `/household/members/${m.id}`)).statusCode).toBe(404);
    expect((await req('owner', 'GET', '/household/members')).json().members).toEqual([]);
  });

  it('unbekannte oder ungültige IDs ergeben 404', async () => {
    expect(
      (await req('owner', 'PATCH', '/household/members/keine-uuid', { name: 'x' })).statusCode,
    ).toBe(404);
    expect(
      (await req('owner', 'DELETE', '/household/members/00000000-0000-4000-8000-000000000000'))
        .statusCode,
    ).toBe(404);
  });

  it('trennt Haushalte strikt voneinander', async () => {
    const m = (await add('Nur A')).json();
    expect((await req('fremd', 'GET', '/household/members')).json().members).toEqual([]);
    expect(
      (await req('fremd', 'PATCH', `/household/members/${m.id}`, { name: 'gehackt' })).statusCode,
    ).toBe(404);
    expect((await req('fremd', 'DELETE', `/household/members/${m.id}`)).statusCode).toBe(404);
    expect((await req('owner', 'GET', '/household/members')).json().members[0].name).toBe('Nur A');
  });

  it('Betrachter dürfen lesen, aber nicht schreiben', async () => {
    const m = (await add('M')).json();
    expect((await req('viewer', 'GET', '/household/members')).statusCode).toBe(200);
    expect((await add('N', 1, 'viewer')).statusCode).toBe(403);
    expect(
      (await req('viewer', 'PATCH', `/household/members/${m.id}`, { name: 'x' })).statusCode,
    ).toBe(403);
    expect((await req('viewer', 'DELETE', `/household/members/${m.id}`)).statusCode).toBe(403);
  });
});
