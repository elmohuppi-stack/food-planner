import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { seedReferenceData } from '../../src/db/seed.js';
import {
  foodProducts,
  foods,
  householdMembers,
  productPrices,
  recipeCategories,
  recipeMetrics,
  recipes,
} from '../../src/db/schema/index.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { createUser } from '../../src/modules/auth/users.js';
import { recomputeRecipes } from '../../src/modules/metrics/compute.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
const PASSWORD = 'correct horse battery';
const TODAY = new Date().toISOString().slice(0, 10);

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

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
const req = (who: string, method: Method, url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, cookies: cookies[who], payload: payload as object });

// ------------------------------------------------------------ Testdaten

interface FoodSpec {
  name: string;
  /** pro 100 g */
  nutrients?: Partial<
    Record<
      'energy_kcal' | 'protein' | 'carbs' | 'fat' | 'fiber' | 'sat_fat' | 'sugar' | 'salt',
      number
    >
  >;
  dietFlags?: string[];
  /** Grundpreis aus einem Produktpreis, Cent pro kg */
  pricePerKg?: number;
  /** Alter des Preises in Tagen (Standard: heute) */
  priceDaysAgo?: number;
  referencePerKg?: number;
}

const FULL = {
  energy_kcal: 100,
  protein: 10,
  carbs: 10,
  fat: 5,
  fiber: 1,
  sat_fat: 1,
  sugar: 1,
  salt: 0.1,
};

async function makeFood(spec: FoodSpec) {
  const [food] = await db
    .insert(foods)
    .values({
      householdId,
      name: spec.name,
      baseUnit: 'g',
      dietFlags: spec.dietFlags ?? [],
      referencePriceCentsPerK:
        spec.referencePerKg === undefined ? null : String(spec.referencePerKg),
    })
    .returning();
  for (const [code, value] of Object.entries(spec.nutrients ?? FULL)) {
    await db.execute(sql`insert into food_nutrients (food_id, nutrient_code, per_100, source_id)
      select ${food!.id}::uuid, ${code}, ${value}, id from nutrition_sources where code = 'manual'`);
  }
  let productId: string | null = null;
  if (spec.pricePerKg !== undefined) {
    const [p] = await db
      .insert(foodProducts)
      .values({ householdId, foodId: food!.id, name: `${spec.name} Packung`, packageSize: '1000' })
      .returning();
    productId = p!.id;
    await db.insert(productPrices).values({
      productId,
      priceCents: spec.pricePerKg,
      packageSize: '1000',
      observedOn: new Date(Date.now() - (spec.priceDaysAgo ?? 0) * 86_400_000)
        .toISOString()
        .slice(0, 10),
      kind: 'purchase',
    });
  }
  return { id: food!.id, productId };
}

const QUARK = {
  energy_kcal: 67,
  protein: 12,
  carbs: 4,
  fat: 0.3,
  fiber: 0,
  sat_fat: 0.2,
  sugar: 4,
  salt: 0.1,
};

const body = (extra: Record<string, unknown> = {}) => ({
  name: 'Testrezept',
  servings: 2,
  ingredients: [],
  ...extra,
});
const ing = (
  foodId: string | null,
  amount: number | null,
  extra: Record<string, unknown> = {},
) => ({
  rawText: `${amount ?? ''} g Zutat`,
  foodId,
  amount,
  unit: 'g',
  ...extra,
});

async function createRecipe(extra: Record<string, unknown> = {}, who = 'owner') {
  const res = await req(who, 'POST', '/recipes', body(extra));
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

// ------------------------------------------------------------------ CRUD

describe('Rezept anlegen und lesen', () => {
  it('speichert alles und liefert Kennzahlen pro Portion mit Berechnungsdetails', async () => {
    const quark = await makeFood({
      name: 'Magerquark',
      nutrients: QUARK,
      pricePerKg: 258,
      dietFlags: ['vegetarian'],
    });
    const [cat] = await db.select().from(recipeCategories).limit(2);
    const r = await createRecipe({
      description: 'Schnell',
      prepMinutes: 5,
      totalMinutes: 10,
      difficulty: 1,
      rating: 5,
      isFavorite: true,
      sourceUrl: 'https://example.test/quark',
      categoryIds: [cat!.id],
      tags: ['Schnell', 'schnell', 'Protein'],
      ingredients: [
        ing(quark.id, 250, { groupLabel: 'Basis', preparation: 'kalt' }),
        { rawText: 'Salz nach Geschmack', foodId: null, amount: null, optional: true },
      ],
      steps: ['Quark in eine Schüssel geben.', 'Verrühren.'],
    });

    expect(r).toMatchObject({
      name: 'Testrezept',
      servings: 2,
      isFavorite: true,
      archived: false,
      cookedCount: 0,
      lastCookedOn: null,
      categories: [{ id: cat!.id }],
      tags: ['Protein', 'Schnell'],
      steps: [
        { position: 1, text: 'Quark in eine Schüssel geben.' },
        { position: 2, text: 'Verrühren.' },
      ],
    });
    expect(r.ingredients).toHaveLength(2);
    expect(r.ingredients[0]).toMatchObject({
      position: 1,
      foodName: 'Magerquark',
      amount: 250,
      unit: 'g',
      groupLabel: 'Basis',
      preparation: 'kalt',
      optional: false,
    });
    expect(r.ingredients[1]).toMatchObject({
      position: 2,
      foodId: null,
      amount: null,
      optional: true,
    });

    // 250 g à 258 ct/kg = 64,5 ct für 2 Portionen
    expect(Number(r.metrics.totalCostCents)).toBeCloseTo(64.5, 4);
    expect(Number(r.metrics.costPerServingCents)).toBeCloseTo(32.25, 4);
    expect(r.metrics).toMatchObject({
      costComplete: true,
      kcal: 83.75,
      protein: 15,
      carbs: 5,
      requiredNutritionComplete: true,
      nutritionComplete: true,
      dietFlags: [],
      costStrategy: 'last_purchase',
      asOf: TODAY,
    });
    expect(r.calculation.ingredients[0]).toMatchObject({ baseAmount: '250', baseUnit: 'g' });
    expect(r.calculation.completeness).toEqual({
      cost: true,
      nutrition: true,
      requiredNutrition: true,
    });
  });

  it('Ernährungsform folgt aus allen Zutaten; „nach Geschmack“ ohne Zuordnung stört nicht, ein Rest ohne Lebensmittel schon', async () => {
    const quark = await makeFood({ name: 'Quark', nutrients: QUARK, dietFlags: ['vegetarian'] });
    const ok = await createRecipe({
      ingredients: [ing(quark.id, 100), { rawText: 'Salz', amount: null }],
    });
    // „Salz“ ohne Lebensmittel und ohne Menge: Ernährungsform unbekannt → keine Aussage
    expect(ok.metrics.dietFlags).toEqual([]);
    const only = await createRecipe({ ingredients: [ing(quark.id, 100)] });
    expect(only.metrics.dietFlags).toEqual(['vegetarian']);
  });

  it('fehlende Daten sind unbekannt statt 0: kein Preis → Kosten unvollständig, ungeordnete Zutat → Issue', async () => {
    const teuer = await makeFood({
      name: 'Ohne Preis',
      nutrients: { energy_kcal: 100, protein: 5, carbs: 5, fat: 5 },
    });
    const r = await createRecipe({ ingredients: [ing(teuer.id, 200), ing(null, 100)] });
    expect(r.metrics.costComplete).toBe(false);
    expect(r.metrics.costPerServingCents).toBeNull();
    expect(r.metrics.requiredNutritionComplete).toBe(false);
    const types = r.calculation.issues.map((i: { type: string }) => i.type);
    expect(types).toContain('UNASSIGNED_FOOD');
    expect(types).toContain('PRICE_MISSING');
    expect(r.metrics.issueCount).toBe(r.calculation.issues.length);
  });

  it('ein Rezept ohne Zutaten ist gültig', async () => {
    const r = await createRecipe();
    expect(r.ingredients).toEqual([]);
    expect(r.metrics).toMatchObject({ costPerServingCents: null });
  });

  it('prüft Eingaben', async () => {
    const bad = async (extra: Record<string, unknown>) =>
      (await req('owner', 'POST', '/recipes', body(extra))).statusCode;
    expect(await bad({ name: ' ' })).toBe(400);
    expect(await bad({ servings: 0 })).toBe(400);
    expect(await bad({ difficulty: 4 })).toBe(400);
    expect(await bad({ rating: 0 })).toBe(400);
    expect(await bad({ prepMinutes: -1 })).toBe(400);
    expect(await bad({ sourceUrl: 'javascript:alert(1)' })).toBe(400);
    expect(await bad({ ingredients: [{ rawText: '' }] })).toBe(400);
    expect(await bad({ ingredients: [{ rawText: 'x', unit: 'eimer' }] })).toBe(400);
    expect(await bad({ ingredients: [{ rawText: 'x', amount: -1 }] })).toBe(400);
    expect(await bad({ steps: [''] })).toBe(400);
    expect(await bad({ ingredients: [ing('00000000-0000-4000-8000-000000000000', 1)] })).toBe(400);
    expect(await bad({ categoryIds: ['00000000-0000-4000-8000-000000000000'] })).toBe(400);
    expect((await req('owner', 'POST', '/recipes', {})).statusCode).toBe(400);
  });

  it('Betrachter lesen nur, fremde Haushalte sehen nichts', async () => {
    const r = await createRecipe();
    expect((await req('viewer', 'GET', `/recipes/${r.id}`)).statusCode).toBe(200);
    expect((await req('viewer', 'POST', '/recipes', body())).statusCode).toBe(403);
    expect((await req('viewer', 'PUT', `/recipes/${r.id}`, body())).statusCode).toBe(403);
    expect((await req('viewer', 'DELETE', `/recipes/${r.id}`)).statusCode).toBe(403);
    expect((await req('viewer', 'POST', `/recipes/${r.id}/cooked`, {})).statusCode).toBe(403);
    for (const [m, u] of [
      ['GET', `/recipes/${r.id}`],
      ['PUT', `/recipes/${r.id}`],
      ['DELETE', `/recipes/${r.id}`],
      ['GET', `/recipes/${r.id}/calculate`],
      ['POST', `/recipes/${r.id}/cooked`],
    ] as const) {
      expect((await req('fremd', m, u, m === 'PUT' ? body() : {})).statusCode, `${m} ${u}`).toBe(
        404,
      );
    }
    expect((await req('fremd', 'GET', '/recipes')).json().total).toBe(0);
    expect((await req('owner', 'GET', '/recipes/keine-uuid')).statusCode).toBe(404);
  });

  it('Lebensmittel eines anderen Haushalts sind nicht verwendbar', async () => {
    const other = await createUser(db, { email: 'dritte@example.test', password: PASSWORD });
    const [f] = await db
      .insert(foods)
      .values({ householdId: other.householdId, name: 'Fremd', baseUnit: 'g' })
      .returning();
    expect(
      (await req('owner', 'POST', '/recipes', body({ ingredients: [ing(f!.id, 1)] }))).statusCode,
    ).toBe(400);
  });
});

describe('PUT ersetzt vollständig', () => {
  it('ersetzt Zutaten, Schritte, Kategorien und Tags und rechnet neu', async () => {
    const a = await makeFood({ name: 'A', nutrients: QUARK, pricePerKg: 1000 });
    const b = await makeFood({ name: 'B', nutrients: QUARK, pricePerKg: 2000 });
    const r = await createRecipe({
      tags: ['alt'],
      steps: ['eins', 'zwei', 'drei'],
      ingredients: [ing(a.id, 100), ing(a.id, 100)],
    });
    expect(Number(r.metrics.totalCostCents)).toBeCloseTo(200, 3);

    const res = await req(
      'owner',
      'PUT',
      `/recipes/${r.id}`,
      body({
        name: 'Neu',
        servings: 4,
        tags: ['neu'],
        steps: ['nur einer'],
        ingredients: [ing(b.id, 500)],
      }),
    );
    expect(res.statusCode).toBe(200);
    const next = res.json();
    expect(next).toMatchObject({ name: 'Neu', servings: 4, tags: ['neu'] });
    expect(next.steps).toEqual([{ position: 1, text: 'nur einer' }]);
    expect(next.ingredients).toHaveLength(1);
    expect(Number(next.metrics.totalCostCents)).toBeCloseTo(1000, 3);
    expect(Number(next.metrics.costPerServingCents)).toBeCloseTo(250, 3);
    expect(
      await db.select().from(recipeMetrics).where(eq(recipeMetrics.recipeId, r.id)),
    ).toHaveLength(4);
  });

  it('ein ungültiges PUT ändert nichts', async () => {
    const a = await makeFood({ name: 'A', nutrients: QUARK });
    const r = await createRecipe({ ingredients: [ing(a.id, 100)], steps: ['bleibt'] });
    const res = await req(
      'owner',
      'PUT',
      `/recipes/${r.id}`,
      body({
        name: 'Kaputt',
        ingredients: [ing('00000000-0000-4000-8000-000000000000', 1)],
      }),
    );
    expect(res.statusCode).toBe(400);
    const after = (await req('owner', 'GET', `/recipes/${r.id}`)).json();
    expect(after).toMatchObject({ name: 'Testrezept', steps: [{ text: 'bleibt' }] });
    expect(after.ingredients).toHaveLength(1);
  });

  it('Tags werden je Haushalt ohne Beachtung der Schreibweise wiederverwendet', async () => {
    await createRecipe({ tags: ['Vegan'] });
    await createRecipe({ tags: ['vegan'] });
    const rows = await db.execute(sql`select name from tags`);
    expect(rows).toEqual([{ name: 'Vegan' }]);
  });
});

describe('Archivieren', () => {
  it('DELETE archiviert; Liste blendet aus, archived=true zeigt, Detail bleibt lesbar', async () => {
    const q = await makeFood({ name: 'Q', nutrients: QUARK, pricePerKg: 500 });
    const r = await createRecipe({ ingredients: [ing(q.id, 100)] });
    expect((await req('owner', 'DELETE', `/recipes/${r.id}`)).statusCode).toBe(204);
    expect((await req('owner', 'DELETE', `/recipes/${r.id}`)).statusCode).toBe(204);
    expect((await req('owner', 'GET', '/recipes')).json().total).toBe(0);
    const withArchived = (await req('owner', 'GET', '/recipes?archived=true')).json();
    expect(withArchived.items[0]).toMatchObject({ id: r.id, archived: true });
    const d = (await req('owner', 'GET', `/recipes/${r.id}`)).json();
    expect(d.archived).toBe(true);
    expect(d.metrics).not.toBeNull();
    // das Lebensmittel bleibt gegen Löschen geschützt
    expect((await req('owner', 'DELETE', `/foods/${q.id}`)).statusCode).toBe(409);
  });
});

// ---------------------------------------------------- automatische Neuberechnung

describe('Automatische Neuberechnung', () => {
  async function listCost(id: string) {
    const list = (await req('owner', 'GET', '/recipes')).json();
    return Number(list.items.find((i: { id: string }) => i.id === id).metrics.costPerServingCents);
  }

  it('Preis ändern → Rezeptkosten in der Liste aktualisiert (T9-Abnahme)', async () => {
    const quark = await makeFood({
      name: 'Quark',
      nutrients: QUARK,
      pricePerKg: 400,
      priceDaysAgo: 10,
    });
    const r = await createRecipe({ servings: 1, ingredients: [ing(quark.id, 500)] });
    expect(await listCost(r.id)).toBeCloseTo(200, 3);

    const res = await req('owner', 'POST', `/products/${quark.productId}/prices`, {
      priceCents: 600,
      packageSize: 1000,
      observedOn: TODAY,
    });
    expect(res.statusCode).toBe(201);
    expect(await listCost(r.id)).toBeCloseTo(300, 3);
    expect(
      Number((await req('owner', 'GET', `/recipes/${r.id}`)).json().metrics.costPerServingCents),
    ).toBeCloseTo(300, 3);
  });

  it('Nährwerte ändern → Kennzahlen aktualisiert', async () => {
    const f = await makeFood({ name: 'Q', nutrients: QUARK });
    const r = await createRecipe({ servings: 1, ingredients: [ing(f.id, 100)] });
    expect(r.metrics.protein).toBe(12);
    await req('owner', 'PUT', `/foods/${f.id}/nutrients`, {
      values: { energy_kcal: 70, protein: 20, carbs: 3, fat: 1 },
    });
    const next = (await req('owner', 'GET', `/recipes/${r.id}`)).json();
    expect(next.metrics).toMatchObject({
      protein: 20,
      kcal: 70,
      nutritionComplete: false,
      requiredNutritionComplete: true,
    });
  });

  it('Umrechnung ändern → Stück-Zutat wird berechenbar', async () => {
    const zwiebel = await makeFood({
      name: 'Zwiebel',
      nutrients: { energy_kcal: 28, protein: 1.2, carbs: 5, fat: 0.2 },
      pricePerKg: 200,
    });
    const r = await createRecipe({
      servings: 1,
      ingredients: [{ rawText: '2 Zwiebeln', foodId: zwiebel.id, amount: 2, unit: 'stueck' }],
    });
    expect(r.metrics.costComplete).toBe(false);
    expect(r.calculation.issues.map((i: { type: string }) => i.type)).toContain('UNCONVERTIBLE');
    await req('owner', 'PUT', `/foods/${zwiebel.id}/conversions`, {
      conversions: [{ unit: 'stueck', baseAmount: 80 }],
    });
    const next = (await req('owner', 'GET', `/recipes/${r.id}`)).json();
    expect(next.metrics.costComplete).toBe(true);
    expect(Number(next.metrics.costPerServingCents)).toBeCloseTo(32, 3);
  });

  it('Produkt wechselt das Lebensmittel → beide Rezepte werden neu gerechnet', async () => {
    const a = await makeFood({ name: 'A', nutrients: QUARK, pricePerKg: 1000 });
    const b = await makeFood({ name: 'B', nutrients: QUARK });
    const ra = await createRecipe({ servings: 1, ingredients: [ing(a.id, 1000)] });
    const rb = await createRecipe({ servings: 1, ingredients: [ing(b.id, 1000)] });
    expect(Number(ra.metrics.costPerServingCents)).toBeCloseTo(1000, 3);
    expect(rb.metrics.costPerServingCents).toBeNull();
    await req('owner', 'PATCH', `/products/${a.productId}`, { foodId: b.id });
    expect(
      (await req('owner', 'GET', `/recipes/${ra.id}`)).json().metrics.costPerServingCents,
    ).toBeNull();
    expect(
      Number((await req('owner', 'GET', `/recipes/${rb.id}`)).json().metrics.costPerServingCents),
    ).toBeCloseTo(1000, 3);
  });

  it('unveränderte Eingaben werden nicht neu geschrieben (Hash)', async () => {
    const f = await makeFood({ name: 'Q', nutrients: QUARK, pricePerKg: 100 });
    const r = await createRecipe({ ingredients: [ing(f.id, 100)] });
    const before = await db
      .select({ at: recipeMetrics.computedAt })
      .from(recipeMetrics)
      .where(eq(recipeMetrics.recipeId, r.id));
    await recomputeRecipes(db, householdId, [r.id]);
    const after = await db
      .select({ at: recipeMetrics.computedAt })
      .from(recipeMetrics)
      .where(eq(recipeMetrics.recipeId, r.id));
    expect(after.map((x) => x.at.getTime()).sort()).toEqual(
      before.map((x) => x.at.getTime()).sort(),
    );
  });

  it('fehlende oder veraltete Kennzahlen (anderer Stichtag) werden beim Lesen nachgerechnet', async () => {
    const f = await makeFood({ name: 'Q', nutrients: QUARK, pricePerKg: 100 });
    const r = await createRecipe({ ingredients: [ing(f.id, 100)] });
    await db.delete(recipeMetrics).where(eq(recipeMetrics.recipeId, r.id));
    expect((await req('owner', 'GET', '/recipes')).json().items[0].metrics).not.toBeNull();
    await db.update(recipeMetrics).set({ asOf: '2020-01-01', inputsHash: 'veraltet' });
    const list = (await req('owner', 'GET', '/recipes')).json();
    expect(list.items[0].metrics.asOf).toBe(TODAY);
  });
});

// ------------------------------------------------------------ Liste und Filter

describe('Liste, Filter und Sortierung', () => {
  /** Rezepte für das SDD-Beispiel 5.2: vegetarisch, ≤ 2,50 € pro Portion, ≥ 25 g Eiweiß, ≤ 30 min */
  async function sdd52() {
    const quark = await makeFood({
      name: 'Magerquark',
      nutrients: QUARK,
      pricePerKg: 258,
      dietFlags: ['vegetarian'],
    });
    const trueffelquark = await makeFood({
      name: 'Trüffelquark',
      nutrients: QUARK,
      pricePerKg: 5000,
      dietFlags: ['vegetarian'],
    });
    const huhn = await makeFood({
      name: 'Hähnchen',
      nutrients: { ...QUARK, protein: 23 },
      pricePerKg: 900,
    });
    const gemuese = await makeFood({
      name: 'Gemüse',
      nutrients: { energy_kcal: 30, protein: 1, carbs: 5, fat: 0.2, fiber: 2 },
      pricePerKg: 200,
      dietFlags: ['vegetarian', 'vegan'],
    });
    const recipesCreated = {
      treffer: await createRecipe({
        name: 'Quarkbowl',
        servings: 1,
        totalMinutes: 20,
        ingredients: [ing(quark.id, 250)],
      }),
      fleisch: await createRecipe({
        name: 'Hähnchenpfanne',
        servings: 1,
        totalMinutes: 25,
        ingredients: [ing(huhn.id, 150)],
      }),
      teuer: await createRecipe({
        name: 'Trüffelquark-Bowl',
        servings: 1,
        totalMinutes: 20,
        ingredients: [ing(trueffelquark.id, 250)],
      }),
      wenigEiweiss: await createRecipe({
        name: 'Gemüsesuppe',
        servings: 1,
        totalMinutes: 20,
        ingredients: [ing(gemuese.id, 300)],
      }),
      langsam: await createRecipe({
        name: 'Langsamer Quark',
        servings: 1,
        totalMinutes: 90,
        ingredients: [ing(quark.id, 250)],
      }),
    };
    return recipesCreated;
  }

  const ids = (res: { json(): { items: Array<{ id: string }> } }) =>
    res.json().items.map((i) => i.id);

  it('SDD 5.2: vegetarisch, ≤ 2,50 €, ≥ 25 g Eiweiß, ≤ 30 min → genau ein Treffer', async () => {
    const r = await sdd52();
    const res = await req(
      'owner',
      'GET',
      '/recipes?diet=vegetarian&costPerServingMax=250&proteinMin=25&timeMax=30',
    );
    expect(res.statusCode).toBe(200);
    expect(ids(res)).toEqual([r.treffer.id]);
    expect(res.json().items[0].metrics).toMatchObject({ protein: 30, dietFlags: ['vegetarian'] });
    // jeder einzelne Filter schließt jeweils genau sein Gegenbeispiel aus
    expect(
      ids(
        await req(
          'owner',
          'GET',
          '/recipes?diet=vegetarian&proteinMin=25&timeMax=30&costPerServingMax=100000',
        ),
      ).sort(),
    ).toEqual([r.treffer.id, r.teuer.id].sort());
    expect(
      ids(
        await req('owner', 'GET', '/recipes?proteinMin=25&costPerServingMax=250&timeMax=30'),
      ).sort(),
    ).toEqual([r.treffer.id, r.fleisch.id].sort());
    expect(ids(await req('owner', 'GET', '/recipes?diet=vegan'))).toEqual([r.wenigEiweiss.id]);
  });

  it('weitere Filter: Nährwert-Grenzen, Gesamtkosten, favorite, q, tag, category, complete', async () => {
    const r = await sdd52();
    const [cat] = await db.select().from(recipeCategories).limit(1);
    await req(
      'owner',
      'PUT',
      `/recipes/${r.treffer.id}`,
      body({
        name: 'Quarkbowl',
        servings: 1,
        totalMinutes: 20,
        isFavorite: true,
        tags: ['Protein'],
        categoryIds: [cat!.id],
        ingredients: [
          {
            rawText: '250 g Magerquark',
            foodId: (await db.select().from(foods).where(eq(foods.name, 'Magerquark')))[0]!.id,
            amount: 250,
            unit: 'g',
          },
        ],
      }),
    );
    const list = async (q: string) => ids(await req('owner', 'GET', `/recipes?${q}`));
    expect(await list('favorite=true')).toEqual([r.treffer.id]);
    expect(await list('tag=protein')).toEqual([r.treffer.id]);
    expect(await list(`category=${cat!.id}`)).toEqual([r.treffer.id]);
    expect(await list('q=hähnchen')).toEqual([r.fleisch.id]);
    expect(await list('kcalMax=100&fiberMin=5')).toEqual([r.wenigEiweiss.id]);
    expect((await list('carbsMax=15&fatMax=1&kcalMin=100')).sort()).toEqual(
      [r.treffer.id, r.langsam.id, r.teuer.id, r.fleisch.id].sort(),
    );
    expect((await list('costTotalMax=70')).sort()).toEqual(
      [r.treffer.id, r.langsam.id, r.wenigEiweiss.id].sort(),
    );
  });

  it('complete=true zeigt nur vollständig berechnete Rezepte', async () => {
    const q = await makeFood({ name: 'Q', nutrients: QUARK, pricePerKg: 100 });
    const ok = await createRecipe({ name: 'Vollständig', ingredients: [ing(q.id, 100)] });
    const lueckenhaft = await createRecipe({
      name: 'Lückenhaft',
      ingredients: [ing(q.id, 100), ing(null, 50)],
    });
    expect(ids(await req('owner', 'GET', '/recipes?complete=true'))).toEqual([ok.id]);
    expect(ids(await req('owner', 'GET', '/recipes?complete=false'))).toEqual([lueckenhaft.id]);
    // Teilwerte erscheinen ohne complete-Filter, sind aber als unvollständig markiert
    const item = (await req('owner', 'GET', '/recipes?q=Lückenhaft')).json().items[0];
    expect(item.metrics).toMatchObject({ costComplete: false });
  });

  it('sortiert nach Kosten, Eiweiß, Zeit, Eiweiß pro Euro und zuletzt gekocht; unbekannte Werte zuletzt', async () => {
    const r = await sdd52();
    const leer = await createRecipe({ name: 'Leer', servings: 1 });
    const order = async (q: string) => ids(await req('owner', 'GET', `/recipes?${q}`));

    // Kosten je Portion: Gemüsesuppe 60 ct, Quarkbowl und Langsamer Quark je 64,5 ct (Namen entscheiden), …
    const byCost = await order('sort=costPerServing');
    expect(byCost.slice(0, 3)).toEqual([r.wenigEiweiss.id, r.langsam.id, r.treffer.id]);
    expect(byCost.at(-1)).toBe(leer.id);
    const costDesc = await order('sort=costPerServing&dir=desc');
    expect(costDesc[0]).toBe(r.teuer.id);
    expect(costDesc.at(-1)).toBe(leer.id);

    expect((await order('sort=protein'))[0]).toBe(r.fleisch.id);
    const byTime = await order('sort=time');
    expect(byTime.at(-2)).toBe(r.langsam.id);
    expect(byTime.at(-1)).toBe(leer.id);

    const byPpe = await order('sort=proteinPerEuro');
    expect(byPpe.slice(0, 2)).toEqual([r.langsam.id, r.treffer.id]);
    expect(byPpe.at(-1)).toBe(leer.id);

    await req('owner', 'POST', `/recipes/${r.fleisch.id}/cooked`, { cookedOn: '2026-12-01' });
    await req('owner', 'POST', `/recipes/${r.treffer.id}/cooked`, { cookedOn: '2026-12-10' });
    expect((await order('sort=lastCooked')).slice(0, 2)).toEqual([r.treffer.id, r.fleisch.id]);

    expect((await order('sort=name'))[0]).toBe(r.wenigEiweiss.id);
  });

  it('teilt in Seiten und prüft Parameter', async () => {
    for (const n of ['a', 'b', 'c']) await createRecipe({ name: `Rezept ${n}` });
    const p2 = (await req('owner', 'GET', '/recipes?pageSize=2&page=2')).json();
    expect(p2).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(p2.items.map((i: { name: string }) => i.name)).toEqual(['Rezept c']);
    for (const q of [
      'page=0',
      'pageSize=500',
      'sort=zufall',
      'diet=paleo',
      'strategy=gratis',
      'favorite=ja',
      'proteinMin=-1',
      'category=nix',
    ])
      expect((await req('owner', 'GET', `/recipes?${q}`)).statusCode, q).toBe(400);
  });

  it('Kostenstrategie: Standard des Haushalts, per Parameter überschreibbar, Referenzpreis als Rückfall', async () => {
    const f = await makeFood({ name: 'Q', nutrients: QUARK, pricePerKg: 400, referencePerKg: 800 });
    const r = await createRecipe({ servings: 1, ingredients: [ing(f.id, 1000)] });
    const cost = async (q = '') => {
      const res = (await req('owner', 'GET', `/recipes?${q}`)).json();
      return {
        strategy: res.strategy,
        cents: Number(
          res.items.find((i: { id: string }) => i.id === r.id).metrics.costPerServingCents,
        ),
      };
    };
    expect(await cost()).toEqual({ strategy: 'last_purchase', cents: 400 });
    const ref = await cost('strategy=reference');
    expect(ref.strategy).toBe('reference');
    expect(ref.cents).toBeCloseTo(800, 3);

    await req('owner', 'PATCH', '/household', { defaultCostStrategy: 'reference' });
    expect((await cost()).strategy).toBe('reference');
    expect((await req('owner', 'GET', `/recipes/${r.id}`)).json().metrics.costStrategy).toBe(
      'reference',
    );
    expect(
      (await req('owner', 'GET', `/recipes/${r.id}?strategy=cheapest`)).json().metrics.costStrategy,
    ).toBe('cheapest');
  });
});

// ------------------------------------------------------ Berechnung, Vergleich, Kochen

describe('Portionsrechner', () => {
  async function setup() {
    const f = await makeFood({ name: 'Q', nutrients: QUARK, pricePerKg: 1000 });
    // 2 Standardportionen, 400 g → 4 € gesamt, 2 € pro Portion; Eiweiß 48 g gesamt
    return createRecipe({ servings: 2, ingredients: [ing(f.id, 400)] });
  }
  const members = async () => {
    for (const [name, portionFactor] of [
      ['A', 1],
      ['B', 1],
      ['C', 0.8],
      ['D', 0.6],
      ['E', 0.5],
    ] as const) {
      await req('owner', 'POST', '/household/members', { name, portionFactor });
    }
  };

  it('skaliert Mengen, Kosten und Nährwerte auf beliebige Portionen', async () => {
    const r = await setup();
    const c = (await req('owner', 'GET', `/recipes/${r.id}/calculate?servings=6`)).json();
    expect(c).toMatchObject({
      recipeId: r.id,
      strategy: 'last_purchase',
      asOf: TODAY,
      scale: '3',
      servings: '6',
    });
    expect(c.ingredients[0].baseAmount).toBe('1200');
    expect(Number(c.totals.costCents.value)).toBeCloseTo(1200, 3);
    expect(Number(c.perServing.costCents.value)).toBeCloseTo(200, 3);
    expect(Number(c.totals.nutrients.protein.value)).toBeCloseTo(144, 3);
    expect(c.totals.costCents.complete).toBe(true);
    expect(c.perMember).toBeUndefined();
  });

  it('ohne servings gilt die Standardportion', async () => {
    const r = await setup();
    const c = (await req('owner', 'GET', `/recipes/${r.id}/calculate`)).json();
    expect(c).toMatchObject({ scale: '1', servings: '2' });
  });

  it('„household“ nutzt die Summe der Faktoren aktiver Mitglieder (3,9) und perMember liefert Anteile', async () => {
    const r = await setup();
    await members();
    const c = (
      await req('owner', 'GET', `/recipes/${r.id}/calculate?servings=household&perMember=true`)
    ).json();
    expect(c.servings).toBe('3.9');
    expect(Number(c.totals.costCents.value)).toBeCloseTo(780, 3);
    expect(c.perMember).toHaveLength(5);
    const kind = c.perMember.find((m: { factor: string }) => m.factor === '0.6');
    expect(Number(kind.costCents.value)).toBeCloseTo(120, 3);
    expect(Number(kind.nutrients.protein.value)).toBeCloseTo(0.6 * 24, 3);
    const sum = c.perMember.reduce(
      (s: number, m: { costCents: { value: string } }) => s + Number(m.costCents.value),
      0,
    );
    expect(sum).toBeCloseTo(780, 3);
    expect(Object.values(c.memberNames)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('inaktive Mitglieder zählen nicht', async () => {
    const r = await setup();
    await members();
    const list = (await req('owner', 'GET', '/household/members')).json();
    const e = list.members.find((m: { name: string }) => m.name === 'E');
    await req('owner', 'PATCH', `/household/members/${e.id}`, { active: false });
    expect(
      (await req('owner', 'GET', `/recipes/${r.id}/calculate?servings=household`)).json().servings,
    ).toBe('3.4');
  });

  it('„household“ ohne Mitglieder → 400 NO_MEMBERS; ungültige Parameter → 400', async () => {
    const r = await setup();
    const res = await req('owner', 'GET', `/recipes/${r.id}/calculate?servings=household`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('NO_MEMBERS');
    for (const q of ['servings=0', 'servings=abc', 'servings=1000', 'strategy=x', 'perMember=ja'])
      expect((await req('owner', 'GET', `/recipes/${r.id}/calculate?${q}`)).statusCode, q).toBe(
        400,
      );
  });

  it('unvollständige Daten bleiben als Mindestwert gekennzeichnet', async () => {
    const f = await makeFood({ name: 'Q', nutrients: QUARK, pricePerKg: 1000 });
    const r = await createRecipe({ servings: 1, ingredients: [ing(f.id, 100), ing(null, 100)] });
    const c = (await req('owner', 'GET', `/recipes/${r.id}/calculate?servings=2`)).json();
    expect(c.totals.costCents).toMatchObject({ complete: false });
    expect(Number(c.totals.costCents.value)).toBeCloseTo(200, 3);
    expect(c.completeness.cost).toBe(false);
    expect(c.issues.map((i: { type: string }) => i.type)).toContain('UNASSIGNED_FOOD');
  });
});

describe('Vergleich', () => {
  it('stellt mehrere Rezepte mit Kennzahlen nebeneinander, in der angefragten Reihenfolge', async () => {
    const a = await makeFood({ name: 'A', nutrients: QUARK, pricePerKg: 1000 });
    const b = await makeFood({ name: 'B', nutrients: { ...QUARK, protein: 20 }, pricePerKg: 500 });
    const r1 = await createRecipe({
      name: 'Eins',
      servings: 1,
      totalMinutes: 10,
      ingredients: [ing(a.id, 100)],
    });
    const r2 = await createRecipe({
      name: 'Zwei',
      servings: 1,
      totalMinutes: 40,
      ingredients: [ing(b.id, 100)],
    });
    const res = await req('owner', 'GET', `/recipes/compare?ids=${r2.id},${r1.id}`);
    expect(res.statusCode).toBe(200);
    const { items, strategy } = res.json();
    expect(strategy).toBe('last_purchase');
    expect(items.map((i: { name: string }) => i.name)).toEqual(['Zwei', 'Eins']);
    expect(items[0]).toMatchObject({ totalMinutes: 40, metrics: { protein: 20 } });
    expect(Number(items[0].metrics.costPerServingCents)).toBeCloseTo(50, 3);
    expect(Number(items[1].metrics.costPerServingCents)).toBeCloseTo(100, 3);
  });

  it('prüft Parameter, Besitz und liefert auch archivierte Rezepte', async () => {
    const a = await createRecipe({ name: 'A' });
    const b = await createRecipe({ name: 'B' });
    const fremd = await createRecipe({ name: 'F' }, 'fremd');
    expect((await req('owner', 'GET', `/recipes/compare?ids=${a.id}`)).statusCode).toBe(400);
    expect((await req('owner', 'GET', '/recipes/compare')).statusCode).toBe(400);
    expect((await req('owner', 'GET', '/recipes/compare?ids=x,y')).statusCode).toBe(400);
    expect((await req('owner', 'GET', `/recipes/compare?ids=${a.id},${fremd.id}`)).statusCode).toBe(
      404,
    );
    await req('owner', 'DELETE', `/recipes/${b.id}`);
    const res = await req('owner', 'GET', `/recipes/compare?ids=${a.id},${b.id}`);
    expect(res.statusCode).toBe(200);
    expect(res.json().items[1]).toMatchObject({ archived: true });
    expect(res.json().items[1].metrics).not.toBeNull();
  });
});

describe('Kochprotokoll', () => {
  it('protokolliert Kochvorgänge, zählt sie und merkt das jüngste Datum', async () => {
    const r = await createRecipe({ servings: 4 });
    const first = await req('owner', 'POST', `/recipes/${r.id}/cooked`, {
      cookedOn: '2026-12-10',
      note: 'lecker',
    });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      cookedOn: '2026-12-10',
      servings: 4,
      note: 'lecker',
      lastCookedOn: '2026-12-10',
    });
    // älterer Termin nachgetragen: „zuletzt gekocht“ geht nicht zurück
    const older = await req('owner', 'POST', `/recipes/${r.id}/cooked`, {
      cookedOn: '2026-11-01',
      servings: 2,
    });
    expect(older.json()).toMatchObject({ servings: 2, lastCookedOn: '2026-12-10' });
    const today = await req('owner', 'POST', `/recipes/${r.id}/cooked`, {});
    expect(today.json().lastCookedOn).toBe(TODAY);
    const d = (await req('owner', 'GET', `/recipes/${r.id}`)).json();
    expect(d).toMatchObject({ cookedCount: 3, lastCookedOn: TODAY });
  });

  it('lehnt Zukunft, ungültige Daten und falsche Mengen ab', async () => {
    const r = await createRecipe();
    for (const b of [
      { cookedOn: '2999-01-01' },
      { cookedOn: '2026-02-31' },
      { cookedOn: '10.12.2026' },
      { servings: 0 },
    ])
      expect(
        (await req('owner', 'POST', `/recipes/${r.id}/cooked`, b)).statusCode,
        JSON.stringify(b),
      ).toBe(400);
  });

  it('Archivieren löscht das Protokoll nicht', async () => {
    const r = await createRecipe();
    await req('owner', 'POST', `/recipes/${r.id}/cooked`, {});
    await req('owner', 'DELETE', `/recipes/${r.id}`);
    expect((await db.execute(sql`select count(*)::int c from recipe_cook_log`))[0]).toEqual({
      c: 1,
    });
    expect((await db.select().from(recipes))[0]?.archivedAt).not.toBeNull();
  });
});

describe('Haushaltsmitglieder bleiben unberührt', () => {
  it('Mitglieder liegen nicht in recipe_metrics (nur Standardportionen)', async () => {
    await req('owner', 'POST', '/household/members', { name: 'X', portionFactor: 1 });
    const r = await createRecipe();
    expect(r.metrics).not.toHaveProperty('perMember');
    expect((await db.select().from(householdMembers)).length).toBe(1);
  });
});

describe('POST /recipes/preview', () => {
  it('rechnet ein ungespeichertes Rezept wie das gespeicherte und speichert nichts', async () => {
    const quark = await makeFood({ name: 'Magerquark', nutrients: QUARK, pricePerKg: 258 });
    const payload = { servings: 2, ingredients: [ing(quark.id, 250)] };
    const res = await req('owner', 'POST', '/recipes/preview', payload);
    expect(res.statusCode, res.body).toBe(200);
    const p = res.json();
    expect(p).toMatchObject({ strategy: 'last_purchase', asOf: TODAY, servings: '2' });
    expect(Number(p.totals.costCents.value)).toBeCloseTo(64.5, 4);
    expect(Number(p.perServing.nutrients.energy_kcal.value)).toBeCloseTo(83.75, 4);
    expect(p.completeness).toEqual({ cost: true, nutrition: true, requiredNutrition: true });

    const saved = await createRecipe({ servings: 2, ingredients: [ing(quark.id, 250)] });
    expect(Number(saved.metrics.costPerServingCents)).toBeCloseTo(
      Number(p.perServing.costCents.value),
      6,
    );
    expect((await db.select().from(recipes)).length).toBe(1);
  });

  it('meldet fehlende Daten als Hinweise und akzeptiert eine Strategie', async () => {
    const f = await makeFood({ name: 'Ohne Preis', nutrients: QUARK });
    const res = await req('owner', 'POST', '/recipes/preview', {
      servings: 1,
      strategy: 'cheapest',
      ingredients: [ing(f.id, 100), { rawText: 'Mystery', foodId: null, amount: 5, unit: 'g' }],
    });
    const p = res.json();
    expect(p.strategy).toBe('cheapest');
    expect(p.completeness.cost).toBe(false);
    expect(p.issues.length).toBeGreaterThan(0);
  });

  it('leeres Rezept, Prüfung der Eingaben, fremde Lebensmittel, Betrachter erlaubt', async () => {
    expect((await req('owner', 'POST', '/recipes/preview', { servings: 2 })).statusCode).toBe(200);
    expect((await req('owner', 'POST', '/recipes/preview', { servings: 0 })).statusCode).toBe(400);
    const own = await makeFood({ name: 'Eigen' });
    const other = await req('fremd', 'POST', '/recipes/preview', {
      servings: 2,
      ingredients: [ing(own.id, 10)],
    });
    expect(other.statusCode).toBe(400);
    expect(
      (
        await req('viewer', 'POST', '/recipes/preview', {
          servings: 2,
          ingredients: [ing(own.id, 10)],
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/recipes/preview',
          payload: { servings: 1 },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe('GET /dashboard', () => {
  it('zählt, mittelt und sortiert; unvollständige Rezepte mit Gründen', async () => {
    const cheap = await makeFood({ name: 'Billig', nutrients: FULL, pricePerKg: 100 });
    const dear = await makeFood({
      name: 'Teuer',
      nutrients: { ...FULL, protein: 30 },
      pricePerKg: 1000,
    });
    const noPrice = await makeFood({ name: 'OhnePreis', nutrients: FULL });
    await createRecipe({ name: 'A günstig', servings: 1, ingredients: [ing(cheap.id, 100)] });
    await createRecipe({ name: 'B teuer', servings: 1, ingredients: [ing(dear.id, 100)] });
    await createRecipe({ name: 'C lückenhaft', servings: 1, ingredients: [ing(noPrice.id, 100)] });
    const gekocht = await createRecipe({ name: 'D gekocht', servings: 1, ingredients: [] });
    await req('owner', 'POST', `/recipes/${gekocht.id}/cooked`, {});

    const res = await req('owner', 'GET', '/dashboard');
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json();
    expect(d).toMatchObject({ strategy: 'last_purchase', recipeCount: 4 });
    expect(d.cheapest.map((r: { name: string }) => r.name)).toEqual(['A günstig', 'B teuer']);
    expect(Number(d.cheapest[0].costPerServingCents)).toBeCloseTo(10, 4);
    expect(d.highestProtein[0].name).toBe('B teuer');
    expect(d.averageCostPerServingCents).toBeCloseTo((10 + 100) / 2, 4);
    expect(d.averageProteinPerServing).toBeCloseTo((10 + 30 + 10) / 3, 4);
    expect(d.incompleteCount).toBe(2);
    expect(d.incomplete.map((r: { name: string }) => r.name)).toContain('C lückenhaft');
    const c = d.incomplete.find((r: { name: string }) => r.name === 'C lückenhaft');
    expect(c.reasons).toEqual([{ code: 'PRICE_MISSING', count: 1 }]);
    expect(d.recentlyCooked).toEqual([{ id: gekocht.id, name: 'D gekocht', lastCookedOn: TODAY }]);
  });

  it('leerer Haushalt, Strategie wählbar, archivierte zählen nicht, Haushalte getrennt', async () => {
    const empty = (await req('owner', 'GET', '/dashboard')).json();
    expect(empty).toMatchObject({
      recipeCount: 0,
      averageCostPerServingCents: null,
      averageProteinPerServing: null,
      cheapest: [],
      incomplete: [],
    });
    const f = await makeFood({ name: 'X', nutrients: FULL, pricePerKg: 100 });
    const r = await createRecipe({ servings: 1, ingredients: [ing(f.id, 100)] });
    expect((await req('owner', 'GET', '/dashboard?strategy=cheapest')).json().strategy).toBe(
      'cheapest',
    );
    expect((await req('fremd', 'GET', '/dashboard')).json().recipeCount).toBe(0);
    await req('owner', 'DELETE', `/recipes/${r.id}`);
    expect((await req('owner', 'GET', '/dashboard')).json().recipeCount).toBe(0);
    expect((await req('owner', 'GET', '/dashboard?strategy=nope')).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/v1/dashboard' })).statusCode).toBe(401);
  });
});
