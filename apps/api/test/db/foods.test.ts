import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { seedReferenceData } from '../../src/db/seed.js';
import {
  foodCategories,
  foodProducts,
  foods,
  productPrices,
  recipeIngredients,
  recipes,
} from '../../src/db/schema/index.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { createUser } from '../../src/modules/auth/users.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
const PASSWORD = 'correct horse battery';

let app: FastifyInstance;
let householdA = '';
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
      LOGIN_RATE_LIMIT_MAX: '100',
    }),
    db,
  });
  const owner = await createUser(db, { email: 'owner@example.test', password: PASSWORD });
  householdA = owner.householdId;
  await createUser(db, {
    email: 'viewer@example.test',
    password: PASSWORD,
    householdId: householdA,
    role: 'viewer',
  });
  await createUser(db, { email: 'fremd@example.test', password: PASSWORD });
  cookies.owner = await loginAs('owner@example.test');
  cookies.viewer = await loginAs('viewer@example.test');
  cookies.fremd = await loginAs('fremd@example.test');
});
afterEach(() => app.close());
afterAll(() => pg.end());

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
const req = (who: string, method: Method, url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, cookies: cookies[who], payload: payload as object });

const create = async (name: string, extra: Record<string, unknown> = {}, who = 'owner') => {
  const res = await req(who, 'POST', '/foods', { name, ...extra });
  expect(res.statusCode).toBe(201);
  return res.json();
};

const FULL = { energy_kcal: 100, protein: 10, carbs: 5, fat: 2 };

async function globalFood(name: string) {
  const [row] = await db.insert(foods).values({ name, baseUnit: 'g' }).returning();
  return row!;
}

describe('Anlegen und Lesen', () => {
  it('legt ein Lebensmittel mit Standardwerten an', async () => {
    const f = await create('Magerquark');
    expect(f).toMatchObject({
      name: 'Magerquark',
      baseUnit: 'g',
      dietFlags: [],
      isGlobal: false,
      aliases: [],
      conversions: [],
      nutrients: [],
      missingRequiredNutrients: ['energy_kcal', 'protein', 'carbs', 'fat'],
    });
  });

  it('speichert alle Felder, bereinigt Listen und normalisiert den Preis', async () => {
    const [cat] = await db.select().from(foodCategories).limit(1);
    const f = await create('Milch', {
      categoryId: cat!.id,
      baseUnit: 'ml',
      densityGPerMl: 1.03,
      dietFlags: ['vegetarian', 'vegetarian', 'gluten_free'],
      seasonMonths: [3, 1, 3],
      referencePriceCentsPerK: 119.5,
      isBasic: true,
      notes: ' frisch ',
    });
    expect(f).toMatchObject({
      baseUnit: 'ml',
      densityGPerMl: 1.03,
      dietFlags: ['vegetarian', 'gluten_free'],
      seasonMonths: [1, 3],
      referencePriceCentsPerK: '119.5000',
      isBasic: true,
      notes: 'frisch',
      category: { id: cat!.id },
    });
    expect((await req('owner', 'GET', `/foods/${f.id}`)).json().name).toBe('Milch');
  });

  it('prüft Eingaben', async () => {
    const bad = async (body: Record<string, unknown>) =>
      (await req('owner', 'POST', '/foods', body)).statusCode;
    expect(await bad({ name: '  ' })).toBe(400);
    expect(await bad({ name: 'X', baseUnit: 'kg' })).toBe(400);
    expect(await bad({ name: 'X', dietFlags: ['paleo'] })).toBe(400);
    expect(await bad({ name: 'X', seasonMonths: [13] })).toBe(400);
    expect(await bad({ name: 'X', densityGPerMl: 0 })).toBe(400);
    expect(await bad({ name: 'X', referencePriceCentsPerK: -1 })).toBe(400);
    expect(await bad({ name: 'X', referencePriceCentsPerK: 'viel' })).toBe(400);
    expect(await bad({ name: 'X', categoryId: '00000000-0000-4000-8000-000000000000' })).toBe(400);
  });

  it('verweigert doppelte Namen (ohne Beachtung der Schreibweise), auch gegen globale', async () => {
    await create('Reis');
    const dup = await req('owner', 'POST', '/foods', { name: 'reis' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('FOOD_EXISTS');
    await globalFood('Hafer');
    expect((await req('owner', 'POST', '/foods', { name: 'HAFER' })).statusCode).toBe(409);
    // anderer Haushalt darf denselben Namen nutzen
    expect((await req('fremd', 'POST', '/foods', { name: 'Reis' })).statusCode).toBe(201);
  });

  it('unbekannte oder ungültige IDs ergeben 404', async () => {
    expect((await req('owner', 'GET', '/foods/keine-uuid')).statusCode).toBe(404);
    expect(
      (await req('owner', 'GET', '/foods/00000000-0000-4000-8000-000000000000')).statusCode,
    ).toBe(404);
  });
});

describe('Änderungen und Rechte', () => {
  it('ändert teilweise und löscht Werte mit null', async () => {
    const f = await create('Mehl', { densityGPerMl: 0.6, notes: 'Typ 405' });
    const res = await req('owner', 'PATCH', `/foods/${f.id}`, {
      name: 'Weizenmehl',
      densityGPerMl: null,
    });
    expect(res.json()).toMatchObject({ name: 'Weizenmehl', densityGPerMl: null, notes: 'Typ 405' });
    expect((await req('owner', 'PATCH', `/foods/${f.id}`, {})).statusCode).toBe(400);
  });

  it('beim Umbenennen zählt das Lebensmittel selbst nicht als Duplikat', async () => {
    const f = await create('Salz');
    expect((await req('owner', 'PATCH', `/foods/${f.id}`, { name: 'SALZ' })).statusCode).toBe(200);
    await create('Pfeffer');
    expect((await req('owner', 'PATCH', `/foods/${f.id}`, { name: 'pfeffer' })).statusCode).toBe(
      409,
    );
  });

  it('Betrachter lesen nur; fremde Haushalte sehen nichts', async () => {
    const f = await create('Butter');
    expect((await req('viewer', 'GET', `/foods/${f.id}`)).statusCode).toBe(200);
    expect((await req('viewer', 'POST', '/foods', { name: 'Neu' })).statusCode).toBe(403);
    expect((await req('viewer', 'PATCH', `/foods/${f.id}`, { name: 'x' })).statusCode).toBe(403);
    expect((await req('viewer', 'DELETE', `/foods/${f.id}`)).statusCode).toBe(403);
    expect((await req('fremd', 'GET', `/foods/${f.id}`)).statusCode).toBe(404);
    expect((await req('fremd', 'PATCH', `/foods/${f.id}`, { name: 'x' })).statusCode).toBe(404);
    expect((await req('fremd', 'DELETE', `/foods/${f.id}`)).statusCode).toBe(404);
  });

  it('globale Lebensmittel sind lesbar, aber schreibgeschützt', async () => {
    const g = await globalFood('Zucker');
    const res = await req('owner', 'GET', `/foods/${g.id}`);
    expect(res.json().isGlobal).toBe(true);
    for (const [m, url, body] of [
      ['PATCH', `/foods/${g.id}`, { name: 'x' }],
      ['DELETE', `/foods/${g.id}`],
      ['PUT', `/foods/${g.id}/nutrients`, { values: {} }],
      ['PUT', `/foods/${g.id}/conversions`, { conversions: [] }],
    ] as const) {
      expect((await req('owner', m, url, body)).statusCode, `${m} ${url}`).toBe(403);
    }
  });

  it('braucht Anmeldung', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/foods' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/foods/search?q=a' })).statusCode).toBe(
      401,
    );
  });
});

describe('Nährwerte', () => {
  it('speichert manuelle Werte; nicht genannte werden entfernt', async () => {
    const f = await create('Haferflocken');
    const res = await req('owner', 'PUT', `/foods/${f.id}/nutrients`, {
      values: { ...FULL, fiber: 0 },
    });
    const body = res.json();
    expect(body.missingRequiredNutrients).toEqual([]);
    expect(body.nutrients).toHaveLength(5);
    expect(body.nutrients.find((n: { code: string }) => n.code === 'fiber')).toMatchObject({
      per100: 0,
      source: 'manual',
      effective: true,
    });

    const again = (
      await req('owner', 'PUT', `/foods/${f.id}/nutrients`, { values: { protein: 12.5 } })
    ).json();
    expect(again.nutrients).toHaveLength(1);
    expect(again.missingRequiredNutrients).toEqual(['energy_kcal', 'carbs', 'fat']);
  });

  it('lehnt negative Werte und unbekannte Nährwerte ab', async () => {
    const f = await create('X');
    expect(
      (await req('owner', 'PUT', `/foods/${f.id}/nutrients`, { values: { fat: -1 } })).statusCode,
    ).toBe(400);
    expect(
      (await req('owner', 'PUT', `/foods/${f.id}/nutrients`, { values: { magie: 1 } })).statusCode,
    ).toBe(400);
  });

  it('bei mehreren Quellen gilt die vertrauenswürdigste, die anderen bleiben sichtbar', async () => {
    const f = await create('Joghurt');
    await db.execute(sql`
      insert into food_nutrients (food_id, nutrient_code, per_100, source_id)
      select ${f.id}::uuid, 'protein', 3.9, id from nutrition_sources where code = 'off'`);
    await req('owner', 'PUT', `/foods/${f.id}/nutrients`, { values: { protein: 4.2 } });
    const protein = (await req('owner', 'GET', `/foods/${f.id}`))
      .json()
      .nutrients.filter((n: { code: string }) => n.code === 'protein');
    expect(protein).toHaveLength(2);
    expect(protein[0]).toMatchObject({ source: 'manual', per100: 4.2, effective: true });
    expect(protein[1]).toMatchObject({ source: 'off', per100: 3.9, effective: false });
  });

  it('wenn nur eine schlechtere Quelle den Wert hat, ist der Wert nicht „fehlend“', async () => {
    const f = await create('Nur OFF');
    await db.execute(sql`
      insert into food_nutrients (food_id, nutrient_code, per_100, source_id)
      select ${f.id}::uuid, 'fat', 1, id from nutrition_sources where code = 'off'`);
    expect((await req('owner', 'GET', `/foods/${f.id}`)).json().missingRequiredNutrients).toEqual([
      'energy_kcal',
      'protein',
      'carbs',
    ]);
  });
});

describe('Umrechnungen', () => {
  it('ersetzt die Liste vollständig', async () => {
    const f = await create('Zwiebel');
    const put = await req('owner', 'PUT', `/foods/${f.id}/conversions`, {
      conversions: [
        { unit: 'stueck', baseAmount: 80 },
        { unit: 'el', baseAmount: 12.5 },
      ],
    });
    expect(put.json()).toEqual([
      { unit: 'el', baseAmount: 12.5 },
      { unit: 'stueck', baseAmount: 80 },
    ]);
    await req('owner', 'PUT', `/foods/${f.id}/conversions`, {
      conversions: [{ unit: 'stueck', baseAmount: 90 }],
    });
    expect((await req('owner', 'GET', `/foods/${f.id}/conversions`)).json()).toEqual([
      { unit: 'stueck', baseAmount: 90 },
    ]);
    await req('owner', 'PUT', `/foods/${f.id}/conversions`, { conversions: [] });
    expect((await req('owner', 'GET', `/foods/${f.id}/conversions`)).json()).toEqual([]);
  });

  it('lehnt feste Einheiten, unbekannte Einheiten, Duplikate und Nullwerte ab', async () => {
    const f = await create('Y');
    const put = async (conversions: unknown[]) =>
      (await req('owner', 'PUT', `/foods/${f.id}/conversions`, { conversions })).statusCode;
    expect(await put([{ unit: 'kg', baseAmount: 1000 }])).toBe(400);
    expect(await put([{ unit: 'eimer', baseAmount: 5 }])).toBe(400);
    expect(
      await put([
        { unit: 'stueck', baseAmount: 5 },
        { unit: 'stueck', baseAmount: 6 },
      ]),
    ).toBe(400);
    expect(await put([{ unit: 'stueck', baseAmount: 0 }])).toBe(400);
  });
});

describe('Aliase', () => {
  it('legt Aliase an und löscht sie; Duplikate werden abgelehnt', async () => {
    const f = await create('Hähnchenbrust');
    const a = await req('owner', 'POST', `/foods/${f.id}/aliases`, { alias: ' Hühnerbrustfilet ' });
    expect(a.statusCode).toBe(201);
    expect(a.json().alias).toBe('Hühnerbrustfilet');
    expect(
      (await req('owner', 'POST', `/foods/${f.id}/aliases`, { alias: 'hühnerbrustfilet' }))
        .statusCode,
    ).toBe(409);
    expect(
      (await req('owner', 'POST', `/foods/${f.id}/aliases`, { alias: 'HÄHNCHENBRUST' })).statusCode,
    ).toBe(409);
    expect((await req('owner', 'GET', `/foods/${f.id}`)).json().aliases).toHaveLength(1);
    expect((await req('owner', 'DELETE', `/foods/${f.id}/aliases/${a.json().id}`)).statusCode).toBe(
      204,
    );
    expect((await req('owner', 'DELETE', `/foods/${f.id}/aliases/${a.json().id}`)).statusCode).toBe(
      404,
    );
  });

  it('ein Alias eines anderen Lebensmittels lässt sich nicht darüber löschen', async () => {
    const a = await create('A');
    const b = await create('B');
    const alias = (await req('owner', 'POST', `/foods/${a.id}/aliases`, { alias: 'Eins' })).json();
    expect((await req('owner', 'DELETE', `/foods/${b.id}/aliases/${alias.id}`)).statusCode).toBe(
      404,
    );
  });
});

describe('Aliase und Haushalte', () => {
  it('auch globale Lebensmittel erhalten Aliase, sichtbar nur für den eigenen Haushalt', async () => {
    const g = await globalFood('Hühnerbrustfilet');
    const a = await req('owner', 'POST', `/foods/${g.id}/aliases`, { alias: 'Hähnchenbrust' });
    expect(a.statusCode).toBe(201);
    expect((await req('owner', 'GET', `/foods/${g.id}`)).json().aliases).toEqual([
      { id: a.json().id, alias: 'Hähnchenbrust' },
    ]);
    expect((await req('fremd', 'GET', `/foods/${g.id}`)).json().aliases).toEqual([]);
    const hit = async (who: string) =>
      (await req(who, 'GET', '/foods/search?q=Hähnchenbrust')).json();
    expect(await hit('owner')).toEqual([
      expect.objectContaining({ matchedAlias: 'Hähnchenbrust' }),
    ]);
    expect(await hit('fremd')).toEqual([]);
    expect((await req('fremd', 'GET', '/foods?q=Hähnchenbrust')).json().total).toBe(0);
    expect((await req('owner', 'GET', '/foods?q=Hähnchenbrust')).json().total).toBe(1);
    // derselbe Text darf im anderen Haushalt eigenständig angelegt werden
    expect(
      (await req('fremd', 'POST', `/foods/${g.id}/aliases`, { alias: 'Hähnchenbrust' })).statusCode,
    ).toBe(201);
  });

  it('einen fremden Alias kann man nicht löschen, den eigenen schon', async () => {
    const g = await globalFood('Mehl Type 405');
    const mine = (
      await req('owner', 'POST', `/foods/${g.id}/aliases`, { alias: 'Weizenmehl' })
    ).json();
    expect((await req('fremd', 'DELETE', `/foods/${g.id}/aliases/${mine.id}`)).statusCode).toBe(
      404,
    );
    expect((await req('owner', 'DELETE', `/foods/${g.id}/aliases/${mine.id}`)).statusCode).toBe(
      204,
    );
  });
});

describe('Liste und Suche', () => {
  it('sucht in Name und Alias, sortiert und teilt in Seiten', async () => {
    await create('Magerquark');
    await create('Quark 40%');
    const huhn = await create('Hähnchenbrust');
    await req('owner', 'POST', `/foods/${huhn.id}/aliases`, { alias: 'Hühnerbrustfilet' });
    await create('Zucker');

    const all = (await req('owner', 'GET', '/foods')).json();
    expect(all.total).toBe(4);
    expect(all.items.map((i: { name: string }) => i.name)).toEqual([
      'Hähnchenbrust',
      'Magerquark',
      'Quark 40%',
      'Zucker',
    ]);

    const quark = (await req('owner', 'GET', '/foods?q=quark')).json();
    expect(quark.items.map((i: { name: string }) => i.name).sort()).toEqual([
      'Magerquark',
      'Quark 40%',
    ]);
    const viaAlias = (await req('owner', 'GET', '/foods?q=hühnerbrust')).json();
    expect(viaAlias.items.map((i: { name: string }) => i.name)).toEqual(['Hähnchenbrust']);

    const page2 = (await req('owner', 'GET', '/foods?pageSize=3&page=2')).json();
    expect(page2).toMatchObject({ total: 4, page: 2, pageSize: 3 });
    expect(page2.items).toHaveLength(1);
  });

  it('LIKE-Sonderzeichen in der Suche wirken nicht als Platzhalter', async () => {
    await create('Quark 40%');
    await create('Quark mager');
    const res = (await req('owner', 'GET', `/foods?q=${encodeURIComponent('40%')}`)).json();
    expect(res.items.map((i: { name: string }) => i.name)).toEqual(['Quark 40%']);
  });

  it('filtert nach Kategorie', async () => {
    const [cat] = await db.select().from(foodCategories).limit(1);
    await create('Mit', { categoryId: cat!.id });
    await create('Ohne');
    const res = (await req('owner', 'GET', `/foods?category=${cat!.id}`)).json();
    expect(res.items.map((i: { name: string }) => i.name)).toEqual(['Mit']);
    expect(res.items[0].categoryName).toBe(cat!.name);
  });

  it('trennt Haushalte, zeigt aber globale Lebensmittel', async () => {
    await create('Meins');
    await create('Deins', {}, 'fremd');
    await globalFood('Allgemein');
    const names = (await req('owner', 'GET', '/foods'))
      .json()
      .items.map((i: { name: string }) => i.name);
    expect(names).toEqual(['Allgemein', 'Meins']);
  });

  it('Unvollständigkeitsfilter: Nährwerte und Preis zählen', async () => {
    const komplett = await create('Komplett', { referencePriceCentsPerK: 200 });
    await req('owner', 'PUT', `/foods/${komplett.id}/nutrients`, { values: FULL });
    const ohnePreis = await create('OhnePreis');
    await req('owner', 'PUT', `/foods/${ohnePreis.id}/nutrients`, { values: FULL });
    await create('OhneAlles');
    const teil = await create('Teilwerte', { referencePriceCentsPerK: 1 });
    await req('owner', 'PUT', `/foods/${teil.id}/nutrients`, { values: { protein: 1 } });

    const names = async (q: string) =>
      (await req('owner', 'GET', `/foods${q}`)).json().items.map((i: { name: string }) => i.name);
    expect(await names('?incomplete=true')).toEqual(['OhneAlles', 'OhnePreis', 'Teilwerte']);
    expect(await names('?incomplete=false')).toEqual(['Komplett']);
    const item = (await req('owner', 'GET', '/foods?q=OhnePreis')).json().items[0];
    expect(item).toMatchObject({ hasNutrients: true, hasPrice: false, incomplete: true });
  });

  it('ein erfasster Produktpreis zählt als bekannter Preis', async () => {
    const f = await create('Mit Produktpreis');
    await req('owner', 'PUT', `/foods/${f.id}/nutrients`, { values: FULL });
    const [p] = await db
      .insert(foodProducts)
      .values({ householdId: householdA, foodId: f.id, name: 'Marke X', packageSize: '500' })
      .returning();
    expect((await req('owner', 'GET', '/foods?incomplete=true')).json().total).toBe(1);
    await db.insert(productPrices).values({
      productId: p!.id,
      priceCents: 199,
      packageSize: '500',
      observedOn: '2026-12-01',
      kind: 'purchase',
    });
    expect((await req('owner', 'GET', '/foods?incomplete=true')).json().total).toBe(0);
  });

  it('prüft Listenparameter', async () => {
    expect((await req('owner', 'GET', '/foods?page=0')).statusCode).toBe(400);
    expect((await req('owner', 'GET', '/foods?pageSize=1000')).statusCode).toBe(400);
    expect((await req('owner', 'GET', '/foods?incomplete=vielleicht')).statusCode).toBe(400);
    expect((await req('owner', 'GET', '/foods?category=nix')).statusCode).toBe(400);
  });

  describe('Schnellsuche', () => {
    const search = async (q: string, who = 'owner') =>
      (await req(who, 'GET', `/foods/search?q=${encodeURIComponent(q)}`)).json() as Array<{
        name: string;
        matchedAlias: string | null;
      }>;

    it('findet Teilstrings, Tippfehler und Aliase; Wortanfang zuerst', async () => {
      await create('Magerquark');
      await create('Quark');
      const huhn = await create('Hähnchenbrust');
      await req('owner', 'POST', `/foods/${huhn.id}/aliases`, { alias: 'Hühnerbrustfilet' });

      expect((await search('quark')).map((h) => h.name)).toEqual(['Quark', 'Magerquark']);
      expect((await search('Magerquak')).map((h) => h.name)[0]).toBe('Magerquark');
      const viaAlias = await search('hühnerbrust');
      expect(viaAlias).toEqual([
        expect.objectContaining({ name: 'Hähnchenbrust', matchedAlias: 'Hühnerbrustfilet' }),
      ]);
      expect((await search('hähnchen'))[0]).toMatchObject({ matchedAlias: null });
      expect(await search('xyzxyz')).toEqual([]);
    });

    it('liefert höchstens 10 Treffer und nur eigene und globale Lebensmittel', async () => {
      for (let i = 0; i < 12; i++) await create(`Apfel ${i}`);
      await create('Apfel fremd', {}, 'fremd');
      await globalFood('Apfel global');
      const hits = await search('apfel');
      expect(hits).toHaveLength(10);
      expect(hits.some((h) => h.name === 'Apfel fremd')).toBe(false);
    });

    it('verlangt einen Suchbegriff', async () => {
      expect((await req('owner', 'GET', '/foods/search')).statusCode).toBe(400);
      expect((await req('owner', 'GET', '/foods/search?q=%20')).statusCode).toBe(400);
    });
  });
});

describe('Verwendung und Löschschutz', () => {
  async function recipeUsing(foodId: string, name = 'Quarkspeise', archived = false) {
    const [r] = await db
      .insert(recipes)
      .values({
        householdId: householdA,
        name,
        servings: '2',
        archivedAt: archived ? new Date() : null,
      })
      .returning();
    await db.insert(recipeIngredients).values({
      recipeId: r!.id,
      position: 1,
      rawText: '250 g Quark',
      foodId,
      amount: '250',
      unit: 'g',
    });
    return r!;
  }

  it('listet Rezepte, die das Lebensmittel nutzen (auch archivierte)', async () => {
    const f = await create('Quark');
    const r = await recipeUsing(f.id);
    await recipeUsing(f.id, 'Altes Rezept', true);
    const usage = (await req('owner', 'GET', `/foods/${f.id}/usage`)).json();
    expect(usage.recipes).toEqual([
      { id: expect.any(String), name: 'Altes Rezept', archived: true, amount: 250, unit: 'g' },
      { id: r.id, name: 'Quarkspeise', archived: false, amount: 250, unit: 'g' },
    ]);
    expect((await req('owner', 'GET', `/foods/${(await create('Leer')).id}/usage`)).json()).toEqual(
      { recipes: [] },
    );
  });

  it('löscht ungenutzte Lebensmittel samt Aliasen, Umrechnungen und Nährwerten', async () => {
    const f = await create('Weg damit');
    await req('owner', 'POST', `/foods/${f.id}/aliases`, { alias: 'Fort' });
    await req('owner', 'PUT', `/foods/${f.id}/nutrients`, { values: FULL });
    await req('owner', 'PUT', `/foods/${f.id}/conversions`, {
      conversions: [{ unit: 'stueck', baseAmount: 1 }],
    });
    expect((await req('owner', 'DELETE', `/foods/${f.id}`)).statusCode).toBe(204);
    expect((await req('owner', 'GET', `/foods/${f.id}`)).statusCode).toBe(404);
    const left = await db.execute(sql`select
      (select count(*) from food_aliases)::int a,
      (select count(*) from food_nutrients)::int n,
      (select count(*) from food_unit_conversions)::int c`);
    expect(left[0]).toEqual({ a: 0, n: 0, c: 0 });
  });

  it('verweigert das Löschen bei Rezeptverwendung oder Produkten mit 409 und Zahlen', async () => {
    const f = await create('Gebraucht');
    await recipeUsing(f.id);
    const res = await req('owner', 'DELETE', `/foods/${f.id}`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({
      code: 'IN_USE',
      details: { recipeIngredients: 1, products: 0 },
    });

    const g = await create('Mit Produkt');
    await db
      .insert(foodProducts)
      .values({ householdId: householdA, foodId: g.id, name: 'P', packageSize: '100' });
    const res2 = await req('owner', 'DELETE', `/foods/${g.id}`);
    expect(res2.statusCode).toBe(409);
    expect(res2.json().error.details).toEqual({ recipeIngredients: 0, products: 1 });
  });
});
