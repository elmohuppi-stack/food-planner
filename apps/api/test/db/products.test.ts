import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExternalProduct } from '@myfood/shared';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { seedReferenceData } from '../../src/db/seed.js';
import { foods, productPrices } from '../../src/db/schema/index.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { createUser } from '../../src/modules/auth/users.js';
import { ProviderError, type FoodDataProvider } from '../../src/modules/food-data/provider.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
const PASSWORD = 'correct horse battery';

const QUARK: ExternalProduct = {
  ean: '4000000000017',
  name: 'Magerquark',
  brand: 'Milchwerk',
  packageSize: 500,
  packageUnit: 'g',
  nutrients: { energy_kcal: 67, protein: 12, carbs: 4, fat: 0.3 },
  source: 'off',
  retrievedAt: '2026-12-14T10:00:00.000Z',
};

let providerMode: 'ok' | 'unknown' | 'down' = 'ok';
const fake: FoodDataProvider = {
  async getProductByBarcode(ean) {
    if (providerMode === 'down') throw new ProviderError('weg');
    return providerMode === 'ok' && ean === QUARK.ean ? QUARK : null;
  },
  async searchProducts() {
    return [QUARK];
  },
};

let app: FastifyInstance;
let foodId = '';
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
  providerMode = 'ok';
  await db.execute(sql`truncate table households, foods cascade`);
  await seedReferenceData(db);
  app = await buildApp({
    config: loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrls().testUrl,
      SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
      LOGIN_RATE_LIMIT_MAX: '100',
    }),
    db,
    foodData: fake,
  });
  const owner = await createUser(db, { email: 'owner@example.test', password: PASSWORD });
  await createUser(db, {
    email: 'viewer@example.test',
    password: PASSWORD,
    householdId: owner.householdId,
    role: 'viewer',
  });
  await createUser(db, { email: 'fremd@example.test', password: PASSWORD });
  cookies.owner = await loginAs('owner@example.test');
  cookies.viewer = await loginAs('viewer@example.test');
  cookies.fremd = await loginAs('fremd@example.test');
  const [f] = await db
    .insert(foods)
    .values({ householdId: owner.householdId, name: 'Magerquark', baseUnit: 'g' })
    .returning();
  foodId = f!.id;
});
afterEach(() => app.close());
afterAll(() => pg.end());

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
const req = (who: string, method: Method, url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, cookies: cookies[who], payload: payload as object });

const product = async (extra: Record<string, unknown> = {}, who = 'owner') => {
  const res = await req(who, 'POST', '/products', {
    foodId,
    name: 'Quark Marke X',
    packageSize: 500,
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
};
const price = (id: string, body: Record<string, unknown>, who = 'owner') =>
  req(who, 'POST', `/products/${id}/prices`, body);

describe('Händler', () => {
  it('legt Händler an und listet sie sortiert; Duplikate werden abgelehnt', async () => {
    expect(
      (await req('owner', 'POST', '/stores', { name: 'REWE Musterstraße', chain: 'rewe' }))
        .statusCode,
    ).toBe(201);
    await req('owner', 'POST', '/stores', { name: 'Aldi' });
    expect((await req('owner', 'POST', '/stores', { name: 'aldi' })).statusCode).toBe(409);
    const list = (await req('owner', 'GET', '/stores')).json();
    expect(list.map((s: { name: string }) => s.name)).toEqual(['Aldi', 'REWE Musterstraße']);
    expect(list[1].chain).toBe('rewe');
  });

  it('trennt Haushalte; Betrachter dürfen nicht anlegen; leerer Name ist ungültig', async () => {
    await req('owner', 'POST', '/stores', { name: 'Lidl' });
    expect((await req('fremd', 'GET', '/stores')).json()).toEqual([]);
    expect((await req('fremd', 'POST', '/stores', { name: 'Lidl' })).statusCode).toBe(201);
    expect((await req('viewer', 'POST', '/stores', { name: 'X' })).statusCode).toBe(403);
    expect((await req('viewer', 'GET', '/stores')).statusCode).toBe(200);
    expect((await req('owner', 'POST', '/stores', { name: ' ' })).statusCode).toBe(400);
  });
});

describe('Produkte', () => {
  it('legt ein Produkt an und liefert Lebensmittel, EAN und ohne Preis latestPrice null', async () => {
    const p = await product({ brand: 'Marke X', ean: '4000000000017' });
    expect(p).toMatchObject({
      foodId,
      foodName: 'Magerquark',
      name: 'Quark Marke X',
      brand: 'Marke X',
      packageSize: 500,
      ean: '4000000000017',
      source: 'manual',
      retrievedAt: null,
      latestPrice: null,
      nutrients: [],
    });
  });

  it('übernimmt bestätigte OFF-Daten mit Quelle, Abrufdatum und Nährwerten am Produkt', async () => {
    const p = await product({ source: 'off', nutrients: { protein: 12, energy_kcal: 67 } });
    expect(p.source).toBe('off');
    expect(p.retrievedAt).toEqual(expect.any(String));
    expect(p.nutrients).toEqual([
      { code: 'energy_kcal', per100: 67, source: 'off' },
      { code: 'protein', per100: 12, source: 'off' },
    ]);
  });

  it('manuell erfasste Nährwerte gelten als Verpackungsangabe', async () => {
    const p = await product({ nutrients: { fat: 0 } });
    expect(p.nutrients).toEqual([{ code: 'fat', per100: 0, source: 'label' }]);
  });

  it('prüft Eingaben und Lebensmittel', async () => {
    const post = async (extra: Record<string, unknown>) =>
      (await req('owner', 'POST', '/products', { foodId, name: 'P', packageSize: 100, ...extra }))
        .statusCode;
    expect(await post({ packageSize: 0 })).toBe(400);
    expect(await post({ name: '' })).toBe(400);
    expect(await post({ ean: '12ab' })).toBe(400);
    expect(await post({ ean: '123' })).toBe(400);
    expect(await post({ source: 'amazon' })).toBe(400);
    expect(await post({ nutrients: { protein: -1 } })).toBe(400);
    expect(await post({ foodId: '00000000-0000-4000-8000-000000000000' })).toBe(400);
    expect(
      (await req('owner', 'POST', '/products', { name: 'P', packageSize: 1 })).statusCode,
    ).toBe(400);
  });

  it('ein Lebensmittel eines anderen Haushalts ist nicht wählbar', async () => {
    const [other] = await db
      .insert(foods)
      .values({
        householdId: (await createUser(db, { email: 'dritte@example.test', password: PASSWORD }))
          .householdId,
        name: 'Fremd',
        baseUnit: 'g',
      })
      .returning();
    const res = await req('owner', 'POST', '/products', {
      foodId: other!.id,
      name: 'P',
      packageSize: 1,
    });
    expect(res.statusCode).toBe(400);
  });

  it('eine EAN gibt es nur einmal', async () => {
    await product({ ean: '4000000000017' });
    const dup = await req('owner', 'POST', '/products', {
      foodId,
      name: 'Nochmal',
      packageSize: 1,
      ean: '4000000000017',
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('EAN_EXISTS');
  });

  it('listet nach Lebensmittel und Suchbegriff gefiltert, mit letztem Preis', async () => {
    const a = await product({ name: 'Quark Bio', brand: 'Alnatura' });
    await product({ name: 'Quark Billig' });
    const [other] = await db
      .insert(foods)
      .values({
        householdId: (await db.execute<{ id: string }>(sql`select id from households limit 1`))[0]!
          .id,
        name: 'Milch',
        baseUnit: 'ml',
      })
      .returning();
    await product({ foodId: other!.id, name: 'Milch 1l', packageSize: 1000 });
    await price(a.id, { priceCents: 129, observedOn: '2026-12-01' });

    const all = (await req('owner', 'GET', '/products')).json();
    expect(all).toHaveLength(3);
    const byFood = (await req('owner', 'GET', `/products?foodId=${foodId}`)).json();
    expect(byFood.map((p: { name: string }) => p.name)).toEqual(['Quark Billig', 'Quark Bio']);
    const bio = (await req('owner', 'GET', '/products?q=alnatura')).json();
    expect(bio).toHaveLength(1);
    expect(bio[0].latestPrice).toMatchObject({
      priceCents: 129,
      observedOn: '2026-12-01',
      storeName: null,
    });
    expect((await req('owner', 'GET', '/products?q=100%25')).json()).toEqual([]);
    expect((await req('owner', 'GET', '/products?foodId=nix')).statusCode).toBe(400);
  });

  it('ändert Produkte teilweise; EAN darf beim selben Produkt gleich bleiben', async () => {
    const p = await product({ ean: '4000000000017' });
    const res = await req('owner', 'PATCH', `/products/${p.id}`, {
      name: 'Neu',
      ean: '4000000000017',
      packageSize: 250,
      brand: null,
    });
    expect(res.json()).toMatchObject({ name: 'Neu', packageSize: 250, brand: null });
    expect((await req('owner', 'PATCH', `/products/${p.id}`, {})).statusCode).toBe(400);
    const q = await product({ name: 'Zweites' });
    expect(
      (await req('owner', 'PATCH', `/products/${q.id}`, { ean: '4000000000017' })).statusCode,
    ).toBe(409);
  });

  it('isoliert Haushalte und schützt vor Betrachtern', async () => {
    const p = await product();
    for (const who of ['fremd']) {
      expect((await req(who, 'GET', `/products/${p.id}`)).statusCode).toBe(404);
      expect((await req(who, 'PATCH', `/products/${p.id}`, { name: 'x' })).statusCode).toBe(404);
      expect((await req(who, 'DELETE', `/products/${p.id}`)).statusCode).toBe(404);
      expect((await req(who, 'GET', `/products/${p.id}/prices`)).statusCode).toBe(404);
      expect((await price(p.id, { priceCents: 1 }, who)).statusCode).toBe(404);
    }
    expect((await req('fremd', 'GET', '/products')).json()).toEqual([]);
    expect((await req('viewer', 'GET', `/products/${p.id}`)).statusCode).toBe(200);
    expect(
      (await req('viewer', 'POST', '/products', { foodId, name: 'x', packageSize: 1 })).statusCode,
    ).toBe(403);
    expect((await req('viewer', 'PATCH', `/products/${p.id}`, { name: 'x' })).statusCode).toBe(403);
    expect((await req('viewer', 'DELETE', `/products/${p.id}`)).statusCode).toBe(403);
    expect((await price(p.id, { priceCents: 1 }, 'viewer')).statusCode).toBe(403);
    expect((await req('owner', 'GET', '/products/keine-uuid')).statusCode).toBe(404);
  });

  it('löscht Produkte ohne Preise samt Nährwerten; mit Preisen 409', async () => {
    const frei = await product({ nutrients: { protein: 1 } });
    expect((await req('owner', 'DELETE', `/products/${frei.id}`)).statusCode).toBe(204);
    expect((await req('owner', 'GET', `/products/${frei.id}`)).statusCode).toBe(404);
    expect((await db.execute(sql`select count(*)::int c from food_nutrients`))[0]).toEqual({
      c: 0,
    });

    const mit = await product({ name: 'Mit Preis' });
    await price(mit.id, { priceCents: 100 });
    const res = await req('owner', 'DELETE', `/products/${mit.id}`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: 'HAS_PRICES', details: { prices: 1 } });
  });
});

describe('Preise', () => {
  it('erfasst Preise mit Grundpreis pro kg; Standardgröße kommt vom Produkt, Datum ist heute', async () => {
    const p = await product({ packageSize: 500 });
    const res = await price(p.id, { priceCents: 129 });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      priceCents: 129,
      packageSize: 500,
      unitPriceCentsPerK: '258.0000',
      observedOn: new Date().toISOString().slice(0, 10),
      kind: 'purchase',
      isOffer: false,
      storeId: null,
    });
  });

  it('hält die Packungsgröße zum Zeitpunkt fest (Shrinkflation) und sortiert die Historie neu→alt', async () => {
    const p = await product({ packageSize: 500 });
    const rewe = (await req('owner', 'POST', '/stores', { name: 'REWE' })).json();
    await price(p.id, { priceCents: 100, observedOn: '2026-10-01', packageSize: 500 });
    await price(p.id, {
      priceCents: 100,
      observedOn: '2026-12-01',
      packageSize: 400,
      storeId: rewe.id,
      isOffer: true,
      kind: 'receipt',
    });
    await price(p.id, { priceCents: 90, observedOn: '2026-11-01' });
    const history = (await req('owner', 'GET', `/products/${p.id}/prices`)).json();
    expect(history.map((h: { observedOn: string }) => h.observedOn)).toEqual([
      '2026-12-01',
      '2026-11-01',
      '2026-10-01',
    ]);
    expect(history[0]).toMatchObject({
      packageSize: 400,
      unitPriceCentsPerK: '250.0000',
      storeName: 'REWE',
      isOffer: true,
      kind: 'receipt',
    });
    const detail = (await req('owner', 'GET', `/products/${p.id}`)).json();
    expect(detail.latestPrice).toMatchObject({
      observedOn: '2026-12-01',
      unitPriceCentsPerK: '250.0000',
      storeName: 'REWE',
    });
  });

  it('bei gleichem Datum gilt der zuletzt erfasste Preis (Korrektur als neue Zeile)', async () => {
    const p = await product();
    await price(p.id, { priceCents: 199, observedOn: '2026-12-01' });
    await price(p.id, { priceCents: 149, observedOn: '2026-12-01' });
    expect((await req('owner', 'GET', `/products/${p.id}`)).json().latestPrice.priceCents).toBe(
      149,
    );
    expect((await req('owner', 'GET', `/products/${p.id}/prices`)).json()).toHaveLength(2);
  });

  it('die Datenbank verhindert nachträgliches Ändern von Preisen', async () => {
    const p = await product();
    await price(p.id, { priceCents: 100 });
    await expect(db.update(productPrices).set({ priceCents: 1 })).rejects.toThrow();
  });

  it('prüft Eingaben, Datum und Händler', async () => {
    const p = await product();
    const bad = async (body: Record<string, unknown>) => (await price(p.id, body)).statusCode;
    expect(await bad({})).toBe(400);
    expect(await bad({ priceCents: -1 })).toBe(400);
    expect(await bad({ priceCents: 1.5 })).toBe(400);
    expect(await bad({ priceCents: 100, packageSize: 0 })).toBe(400);
    expect(await bad({ priceCents: 100, kind: 'geschenkt' })).toBe(400);
    expect(await bad({ priceCents: 100, observedOn: '14.12.2026' })).toBe(400);
    expect(await bad({ priceCents: 100, observedOn: '2026-02-31' })).toBe(400);
    expect(await bad({ priceCents: 100, observedOn: '2999-01-01' })).toBe(400);
    expect(await bad({ priceCents: 100, storeId: '00000000-0000-4000-8000-000000000000' })).toBe(
      400,
    );
    const fremdStore = (await req('fremd', 'POST', '/stores', { name: 'Fremd-Markt' })).json();
    expect(await bad({ priceCents: 100, storeId: fremdStore.id })).toBe(400);
    expect(await bad({ priceCents: 0 })).toBe(201);
  });
});

describe('Produktabfrage (Lookup)', () => {
  it('liefert die Anbieterdaten zur Bestätigung und speichert nichts', async () => {
    const res = await req('owner', 'GET', '/products/lookup?ean=4000000000017');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(QUARK);
    expect((await req('owner', 'GET', '/products')).json()).toEqual([]);
  });

  it('unbekannte EAN → 404 PRODUCT_NOT_FOUND', async () => {
    providerMode = 'unknown';
    const res = await req('owner', 'GET', '/products/lookup?ean=4000000000017');
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('PRODUCT_NOT_FOUND');
  });

  it('Anbieter gestört → 502 mit Hinweis auf manuelle Eingabe', async () => {
    providerMode = 'down';
    const res = await req('owner', 'GET', '/products/lookup?ean=4000000000017');
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('PROVIDER_UNAVAILABLE');
    expect(res.json().error.message).toContain('manuell');
  });

  it('prüft die EAN und braucht Anmeldung', async () => {
    expect((await req('owner', 'GET', '/products/lookup?ean=abc')).statusCode).toBe(400);
    expect((await req('owner', 'GET', '/products/lookup')).statusCode).toBe(400);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/products/lookup?ean=4000000000017' }))
        .statusCode,
    ).toBe(401);
  });

  it('ist ratenbegrenzt, damit der Anbieter nicht überlastet wird', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++)
      last = (await req('owner', 'GET', '/products/lookup?ean=4000000000017')).statusCode;
    expect(last).toBe(429);
  });
});
