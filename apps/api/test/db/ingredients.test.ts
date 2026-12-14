import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { seedReferenceData } from '../../src/db/seed.js';
import { foods } from '../../src/db/schema/index.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { createUser } from '../../src/modules/auth/users.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
const PASSWORD = 'correct horse battery';

let app: FastifyInstance;
let householdId = '';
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
  await seedReferenceData(db);
  app = await buildApp({
    config: loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrls().testUrl,
      SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
      LOGIN_RATE_LIMIT_MAX: '200',
    }),
    db,
  });
  const owner = await createUser(db, { email: 'owner@example.test', password: PASSWORD });
  householdId = owner.householdId;
  await createUser(db, {
    email: 'viewer@example.test',
    password: PASSWORD,
    householdId,
    role: 'viewer',
  });
  await createUser(db, { email: 'fremd@example.test', password: PASSWORD });
  cookies.owner = await loginAs('owner@example.test');
  cookies.viewer = await loginAs('viewer@example.test');
  cookies.fremd = await loginAs('fremd@example.test');
});
afterEach(() => app.close());
afterAll(() => pg.end());

type Method = 'GET' | 'POST';
const req = (who: string, method: Method, url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, cookies: cookies[who], payload: payload as object });

const food = async (name: string, owned = true) => {
  const [f] = await db
    .insert(foods)
    .values({ householdId: owned ? householdId : null, name, baseUnit: 'g' })
    .returning();
  return f!;
};
const parse = async (lines: string[], who = 'owner') => {
  const res = await req(who, 'POST', '/ingredients/parse', { lines });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().lines as Array<{
    index: number;
    kind: string;
    name: string;
    amount: number | null;
    unit: string | null;
    selectedFoodId: string | null;
    candidates: Array<{ foodId: string; name: string; score: number; matchedAlias: string | null }>;
    parts: string[];
  }>;
};

describe('POST /ingredients/parse', () => {
  it('zerlegt Zeilen und wählt ein eindeutiges Lebensmittel vor', async () => {
    const zwiebel = await food('Zwiebel');
    await food('Mehl');
    const [a, b] = await parse(['2-3 Zwiebeln, gewürfelt', '200 g Mehl']);
    expect(a).toMatchObject({
      index: 0,
      amount: 2.5,
      unit: 'stueck',
      name: 'Zwiebeln',
      preparation: 'gewürfelt',
    });
    expect(a!.selectedFoodId).toBe(zwiebel.id);
    expect(a!.candidates[0]).toMatchObject({
      foodId: zwiebel.id,
      name: 'Zwiebel',
      matchedAlias: null,
    });
    expect(a!.candidates[0]!.score).toBeGreaterThanOrEqual(0.6);
    expect(b).toMatchObject({ amount: 200, unit: 'g', name: 'Mehl' });
    expect(b!.candidates[0]!.score).toBe(1);
  });

  it('findet Aliase und nennt den Alias', async () => {
    const huhn = await food('Hähnchenbrust');
    await req('owner', 'POST', `/foods/${huhn.id}/aliases`, { alias: 'Hühnerbrustfilet' });
    const [l] = await parse(['300 g Hühnerbrustfilet']);
    expect(l!.selectedFoodId).toBe(huhn.id);
    expect(l!.candidates[0]).toMatchObject({
      name: 'Hähnchenbrust',
      matchedAlias: 'Hühnerbrustfilet',
      score: 1,
    });
  });

  it('wählt nichts vor, wenn zwei Lebensmittel fast gleich gut passen', async () => {
    await food('Rote Paprika');
    await food('Rote Beete');
    const [l] = await parse(['1 Rote']);
    expect(l!.candidates.length).toBeGreaterThanOrEqual(2);
    expect(l!.selectedFoodId).toBeNull();
  });

  it('liefert höchstens 5 Kandidaten, beste zuerst', async () => {
    for (const n of [
      'Tomaten',
      'Tomatenmark',
      'Tomatensauce',
      'Tomatensaft',
      'Tomatenketchup',
      'Tomatenpüree',
      'Tomatensuppe',
    ])
      await food(n);
    const [l] = await parse(['Tomate']);
    expect(l!.candidates).toHaveLength(5);
    const scores = l!.candidates.map((c) => c.score);
    expect(scores).toEqual([...scores].sort((x, y) => y - x));
  });

  it('wählt nichts vor bei schwacher Ähnlichkeit oder ohne Treffer', async () => {
    await food('Zwiebel');
    const [weak, none] = await parse(['Zwerg', 'Xylophon']);
    expect(weak!.selectedFoodId).toBeNull();
    expect(none).toMatchObject({ candidates: [], selectedFoodId: null });
  });

  it('kennt globale Lebensmittel, aber keine fremden', async () => {
    const g = await food('Hafer', false);
    await createUser(db, { email: 'dritte@example.test', password: PASSWORD }).then(async (u) => {
      await db
        .insert(foods)
        .values({ householdId: u.householdId, name: 'Geheimzutat', baseUnit: 'g' });
    });
    expect((await parse(['100 g Hafer']))[0]!.selectedFoodId).toBe(g.id);
    expect((await parse(['1 Geheimzutat']))[0]!.candidates).toEqual([]);
  });

  it('Zwischenüberschriften, leere Zeilen, Zutaten ohne Menge und Listen', async () => {
    await food('Salz');
    const lines = await parse(['Für die Soße:', '', 'Salz', 'Salz und Pfeffer', '200 g']);
    expect(lines.map((l) => l.kind)).toEqual([
      'heading',
      'empty',
      'ingredient',
      'ingredient',
      'ingredient',
    ]);
    expect(lines[2]).toMatchObject({ amount: null, unit: null, name: 'Salz' });
    expect(lines[2]!.selectedFoodId).not.toBeNull();
    expect(lines[3]).toMatchObject({ parts: ['Salz', 'Pfeffer'], candidates: [] });
    expect(lines[4]).toMatchObject({ warnings: ['NO_NAME'], candidates: [] });
    expect(lines[0]!.candidates).toEqual([]);
  });

  it('behandelt Sonderzeichen im Namen sicher (keine SQL-Injektion, kein Fehler)', async () => {
    await food('Zwiebel');
    const lines = await parse([
      "1 Zwiebel'; drop table foods; --",
      '2 %_\\ Zwiebeln',
      '1 "Quoted" Zwiebel',
    ]);
    expect(lines).toHaveLength(3);
    expect((await db.execute(sql`select count(*)::int c from foods`))[0]).toEqual({ c: 1 });
  });

  it('gleiche Namen in mehreren Zeilen bekommen dieselben Kandidaten', async () => {
    const z = await food('Zwiebel');
    const lines = await parse(['1 Zwiebel', '2 Zwiebel']);
    expect(lines.map((l) => l.selectedFoodId)).toEqual([z.id, z.id]);
  });

  it('prüft Eingaben und braucht Anmeldung', async () => {
    const bad = async (body: unknown) =>
      (await req('owner', 'POST', '/ingredients/parse', body)).statusCode;
    expect(await bad({})).toBe(400);
    expect(await bad({ lines: [] })).toBe(400);
    expect(await bad({ lines: [1] })).toBe(400);
    expect(await bad({ lines: ['x'.repeat(501)] })).toBe(400);
    expect(await bad({ lines: Array.from({ length: 201 }, () => 'x') })).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/ingredients/parse',
          payload: { lines: ['x'] },
        })
      ).statusCode,
    ).toBe(401);
  });

  it('Betrachter dürfen parsen (nur Lesen)', async () => {
    expect(
      (await req('viewer', 'POST', '/ingredients/parse', { lines: ['1 Ei'] })).statusCode,
    ).toBe(200);
  });
});

describe('POST /ingredients/learn', () => {
  it('speichert abweichenden Text als Alias; danach wird er automatisch erkannt', async () => {
    const huhn = await food('Hähnchenbrust');
    expect((await parse(['400 g Hühnerbrust']))[0]!.selectedFoodId).toBeNull();
    const res = await req('owner', 'POST', '/ingredients/learn', {
      term: '  Hühnerbrust ',
      foodId: huhn.id,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ created: true, alias: { alias: 'Hühnerbrust' } });
    const [l] = await parse(['400 g Hühnerbrust']);
    expect(l!.selectedFoodId).toBe(huhn.id);
    expect(l!.candidates[0]).toMatchObject({ matchedAlias: 'Hühnerbrust', score: 1 });
  });

  it('legt nichts an, wenn der Text dem Namen oder einem Alias entspricht', async () => {
    const f = await food('Hähnchenbrust');
    const same = await req('owner', 'POST', '/ingredients/learn', {
      term: 'hähnchenbrust',
      foodId: f.id,
    });
    expect(same.json()).toEqual({ created: false, alias: null });
    await req('owner', 'POST', '/ingredients/learn', { term: 'Huhn', foodId: f.id });
    const again = await req('owner', 'POST', '/ingredients/learn', { term: 'HUHN', foodId: f.id });
    expect(again.json()).toMatchObject({ created: false, alias: { alias: 'Huhn' } });
    expect((await db.execute(sql`select count(*)::int c from food_aliases`))[0]).toEqual({ c: 1 });
  });

  it('lernt auch an globalen Lebensmitteln, aber nur für den eigenen Haushalt', async () => {
    const g = await food('Hühnerbrustfilet', false);
    await req('owner', 'POST', '/ingredients/learn', { term: 'Hähnchenfilet', foodId: g.id });
    expect((await parse(['1 Hähnchenfilet']))[0]!.selectedFoodId).toBe(g.id);
    expect((await parse(['1 Hähnchenfilet'], 'fremd'))[0]!.selectedFoodId).toBeNull();
  });

  it('prüft Lebensmittel, Rechte und Eingaben', async () => {
    const mine = await food('Mehl');
    const other = await createUser(db, { email: 'vierte@example.test', password: PASSWORD });
    const [foreign] = await db
      .insert(foods)
      .values({ householdId: other.householdId, name: 'Fremd', baseUnit: 'g' })
      .returning();
    expect(
      (await req('owner', 'POST', '/ingredients/learn', { term: 'x', foodId: foreign!.id }))
        .statusCode,
    ).toBe(404);
    expect(
      (await req('viewer', 'POST', '/ingredients/learn', { term: 'x', foodId: mine.id }))
        .statusCode,
    ).toBe(403);
    expect(
      (await req('owner', 'POST', '/ingredients/learn', { term: '', foodId: mine.id })).statusCode,
    ).toBe(400);
    expect(
      (await req('owner', 'POST', '/ingredients/learn', { term: 'x', foodId: 'nix' })).statusCode,
    ).toBe(400);
  });
});
