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
  const owner = await createUser(db, {
    email: 'owner@example.test',
    password: PASSWORD,
    displayName: 'Geheimer Name',
  });
  householdId = owner.householdId;
  await createUser(db, {
    email: 'viewer@example.test',
    password: PASSWORD,
    householdId,
    role: 'viewer',
  });
  await createUser(db, {
    email: 'fremd@example.test',
    password: PASSWORD,
    householdName: 'Anderer Haushalt',
  });
  cookies.owner = await loginAs('owner@example.test');
  cookies.viewer = await loginAs('viewer@example.test');
  cookies.fremd = await loginAs('fremd@example.test');
});
afterEach(() => app.close());
afterAll(() => pg.end());

const call = (
  who: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  payload?: unknown,
) =>
  app.inject({ method, url: `/api/v1${url}`, cookies: cookies[who], payload: payload as object });

async function fillHousehold() {
  await call('owner', 'POST', '/household/members', { name: 'Elmar', portionFactor: 1 });
  await call('owner', 'POST', '/household/members', {
    name: 'Kind',
    portionFactor: 0.6,
    active: false,
  });
  const store = (await call('owner', 'POST', '/stores', { name: 'REWE', chain: 'rewe' })).json();
  const quark = (
    await call('owner', 'POST', '/foods', {
      name: 'Magerquark',
      dietFlags: ['vegetarian'],
      referencePriceCentsPerK: 250,
    })
  ).json();
  await call('owner', 'PUT', `/foods/${quark.id}/nutrients`, {
    values: { energy_kcal: 67, protein: 12 },
  });
  await call('owner', 'PUT', `/foods/${quark.id}/conversions`, {
    conversions: [{ unit: 'becher', baseAmount: 250 }],
  });
  await call('owner', 'POST', `/foods/${quark.id}/aliases`, { alias: 'Quark mager' });
  const [bls] = await db
    .insert(foods)
    .values({ name: 'Hafer (BLS)', baseUnit: 'g', blsCode: 'H123456' })
    .returning();
  await call('owner', 'POST', `/foods/${bls!.id}/aliases`, { alias: 'Haferflocken' });
  const product = (
    await call('owner', 'POST', '/products', {
      foodId: quark.id,
      name: 'Quark Marke X',
      packageSize: 500,
      ean: '4000000000017',
      nutrients: { fat: 0.3 },
    })
  ).json();
  await call('owner', 'POST', `/products/${product.id}/prices`, {
    priceCents: 129,
    observedOn: '2026-12-01',
    storeId: store.id,
    kind: 'receipt',
  });
  await call('owner', 'POST', `/products/${product.id}/prices`, {
    priceCents: 119,
    observedOn: '2026-12-10',
    isOffer: true,
  });
  const recipe = (
    await call('owner', 'POST', '/recipes', {
      name: 'Quarkspeise',
      servings: 2,
      tags: ['Schnell'],
      ingredients: [
        { rawText: '250 g Magerquark', foodId: quark.id, amount: 250, unit: 'g' },
        { rawText: '50 g Haferflocken', foodId: bls!.id, amount: 50, unit: 'g' },
        { rawText: 'Salz', amount: null },
      ],
      steps: ['Mischen.'],
    })
  ).json();
  await call('owner', 'POST', `/recipes/${recipe.id}/cooked`, {
    cookedOn: '2026-12-05',
    note: 'gut',
  });
  return { quark, bls: bls!, product, recipe, store };
}

describe('GET /export', () => {
  it('liefert alle eigenen Daten als herunterladbares JSON', async () => {
    const { quark, bls, product, recipe, store } = await fillHousehold();
    const res = await call('owner', 'GET', '/export');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="myfood-export-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    const d = JSON.parse(res.body);

    expect(d).toMatchObject({
      exportVersion: 1,
      household: { defaultCostStrategy: 'last_purchase' },
    });
    expect(d.members.map((m: { name: string }) => m.name)).toEqual(['Elmar', 'Kind']);
    expect(d.members[1]).toMatchObject({ portionFactor: 0.6, active: false });
    expect(d.stores).toEqual([{ id: store.id, name: 'REWE', chain: 'rewe' }]);

    expect(d.foods).toHaveLength(1);
    expect(d.foods[0]).toMatchObject({
      id: quark.id,
      name: 'Magerquark',
      dietFlags: ['vegetarian'],
      conversions: [{ unit: 'becher', baseAmount: 250 }],
    });
    expect(
      d.foods[0].nutrients.map((n: { code: string; source: string }) => [n.code, n.source]),
    ).toEqual([
      ['energy_kcal', 'manual'],
      ['protein', 'manual'],
    ]);
    expect(d.referencedGlobalFoods).toEqual([
      { id: bls.id, name: 'Hafer (BLS)', blsCode: 'H123456' },
    ]);
    expect(d.aliases.map((a: { alias: string }) => a.alias)).toEqual([
      'Haferflocken',
      'Quark mager',
    ]);

    expect(d.products[0]).toMatchObject({
      id: product.id,
      ean: '4000000000017',
      nutrients: [{ code: 'fat', per100: 0.3, source: 'label' }],
    });
    expect(d.products[0].prices).toEqual([
      {
        priceCents: 129,
        packageSize: 500,
        storeId: store.id,
        observedOn: '2026-12-01',
        kind: 'receipt',
        isOffer: false,
      },
      {
        priceCents: 119,
        packageSize: 500,
        storeId: null,
        observedOn: '2026-12-10',
        kind: 'purchase',
        isOffer: true,
      },
    ]);

    const r = d.recipes[0];
    expect(r).toMatchObject({
      id: recipe.id,
      name: 'Quarkspeise',
      tags: ['Schnell'],
      lastCookedOn: '2026-12-05',
      archived: false,
      hasImage: false,
    });
    expect(
      r.ingredients.map((i: { position: number; rawText: string }) => [i.position, i.rawText]),
    ).toEqual([
      [1, '250 g Magerquark'],
      [2, '50 g Haferflocken'],
      [3, 'Salz'],
    ]);
    expect(r.ingredients[2]).toMatchObject({ foodId: null, amount: null });
    expect(r.steps).toEqual([{ position: 1, text: 'Mischen.' }]);
    expect(r.cookLog).toEqual([{ cookedOn: '2026-12-05', servings: 2, note: 'gut' }]);
  });

  it('enthält keine Zugangsdaten, Benutzerkonten oder Kennzahlen', async () => {
    await fillHousehold();
    const body = (await call('owner', 'GET', '/export')).body;
    for (const forbidden of [
      'argon2',
      'password',
      'owner@example.test',
      'viewer@example.test',
      'Geheimer Name',
      'token',
      'myfood_session',
      'recipe_metrics',
      'costPerServing',
    ]) {
      expect(body.toLowerCase(), forbidden).not.toContain(forbidden.toLowerCase());
    }
    expect(Object.keys(JSON.parse(body)).sort()).toEqual(
      [
        'aliases',
        'exportVersion',
        'exportedAt',
        'foods',
        'household',
        'members',
        'note',
        'products',
        'recipes',
        'referencedGlobalFoods',
        'stores',
      ].sort(),
    );
  });

  it('enthält nur Daten des eigenen Haushalts', async () => {
    await fillHousehold();
    const other = JSON.parse((await call('fremd', 'GET', '/export')).body);
    expect(other.household.name).toBe('Anderer Haushalt');
    for (const key of [
      'members',
      'stores',
      'foods',
      'aliases',
      'products',
      'recipes',
      'referencedGlobalFoods',
    ]) {
      expect(other[key], key).toEqual([]);
    }
  });

  it('enthält archivierte Rezepte (mit Markierung)', async () => {
    const { recipe } = await fillHousehold();
    await call('owner', 'GET', `/recipes/${recipe.id}`);
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/recipes/${recipe.id}`,
      cookies: cookies.owner,
    });
    const d = JSON.parse((await call('owner', 'GET', '/export')).body);
    expect(d.recipes[0]).toMatchObject({ id: recipe.id, archived: true });
  });

  it('Betrachter dürfen exportieren, ohne Anmeldung nicht', async () => {
    await fillHousehold();
    expect((await call('viewer', 'GET', '/export')).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/export' })).statusCode).toBe(401);
  });

  it('ein leerer Haushalt ergibt ein gültiges Export-Dokument', async () => {
    const d = JSON.parse((await call('owner', 'GET', '/export')).body);
    expect(d).toMatchObject({ exportVersion: 1, members: [], recipes: [], foods: [] });
  });
});
