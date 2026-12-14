import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { seedReferenceData, RECIPE_CATEGORY_NAMES } from '../../src/db/seed.js';
import {
  foodAliases,
  foodNutrients,
  foodProducts,
  foodUnitConversions,
  foods,
  householdMembers,
  households,
  nutrientDefinitions,
  nutritionSources,
  productPrices,
  recipeCategories,
  recipeIngredients,
  recipeMetrics,
  recipes,
  tags,
  users,
} from '../../src/db/schema/index.js';
import { openTestDb } from './test-db.js';

const { db, sql: pg } = openTestDb();

afterAll(async () => {
  await pg.end();
});

/** Leert alle Nutzerdaten, lässt aber die Stammdaten (Kategorien, Nährwertdefinitionen, Quellen) stehen. */
beforeEach(async () => {
  await db.execute(sql`truncate table households, foods cascade`);
});

/** Wartet auf einen Datenbankfehler und gibt dessen Meldung (inkl. Constraint-Name) zurück. */
async function dbError(promise: PromiseLike<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    const e = err as { message?: string; cause?: { message?: string; constraint_name?: string } };
    return [e.message, e.cause?.message, e.cause?.constraint_name].filter(Boolean).join(' | ');
  }
  throw new Error('Es wurde ein Datenbankfehler erwartet, aber keiner ausgelöst.');
}

async function newHousehold() {
  const [h] = await db.insert(households).values({ name: 'Test' }).returning();
  return h!;
}

async function newFood(name = 'Magerquark', over: Partial<typeof foods.$inferInsert> = {}) {
  const [f] = await db
    .insert(foods)
    .values({ name, baseUnit: 'g', ...over })
    .returning();
  return f!;
}

async function sourceId(code = 'bls_4_0') {
  const [s] = await db.select().from(nutritionSources).where(eq(nutritionSources.code, code));
  return s!.id;
}

describe('Migrationen und Stammdaten', () => {
  it('pg_trgm ist installiert', async () => {
    const rows = await db.execute(sql`select extname from pg_extension where extname = 'pg_trgm'`);
    expect(rows).toHaveLength(1);
  });

  it('legt die Stammdaten an', async () => {
    const cats = await db.select().from(recipeCategories);
    expect(cats.map((c) => c.name).sort()).toEqual([...RECIPE_CATEGORY_NAMES].sort());
    const nutrients = await db.select().from(nutrientDefinitions);
    expect(nutrients).toHaveLength(8);
    expect(
      nutrients
        .filter((n) => n.required)
        .map((n) => n.code)
        .sort(),
    ).toEqual(['carbs', 'energy_kcal', 'fat', 'protein']);
    const sources = await db.select().from(nutritionSources);
    expect(sources.map((s) => s.code).sort()).toEqual([
      'bls_4_0',
      'label',
      'manual',
      'off',
      'starter',
    ]);
  });

  it('der Seed ist idempotent und überschreibt keine Anpassungen', async () => {
    await db
      .update(recipeCategories)
      .set({ sortOrder: 99 })
      .where(eq(recipeCategories.name, 'Backen'));
    await seedReferenceData(db);
    await seedReferenceData(db);
    expect(await db.select().from(recipeCategories)).toHaveLength(RECIPE_CATEGORY_NAMES.length);
    const [backen] = await db
      .select()
      .from(recipeCategories)
      .where(eq(recipeCategories.name, 'Backen'));
    expect(backen?.sortOrder).toBe(99);
    await db
      .update(recipeCategories)
      .set({ sortOrder: 11 })
      .where(eq(recipeCategories.name, 'Backen'));
  });
});

describe('Haushalt', () => {
  it('Portionsfaktor muss größer als 0 sein', async () => {
    const h = await newHousehold();
    expect(
      await dbError(
        db.insert(householdMembers).values({ householdId: h.id, name: 'X', portionFactor: '0' }),
      ),
    ).toContain('household_members_factor_check');
    await db
      .insert(householdMembers)
      .values({ householdId: h.id, name: 'Kind', portionFactor: '0.60' });
  });

  it('Kostenstrategie und Rolle werden geprüft', async () => {
    expect(
      await dbError(db.insert(households).values({ name: 'X', defaultCostStrategy: 'egal' })),
    ).toContain('households_cost_strategy_check');
    const h = await newHousehold();
    expect(
      await dbError(
        db
          .insert(users)
          .values({ householdId: h.id, email: 'a@b.de', passwordHash: 'x', role: 'god' }),
      ),
    ).toContain('users_role_check');
  });

  it('E-Mail-Adressen müssen klein geschrieben und eindeutig sein', async () => {
    const h = await newHousehold();
    expect(
      await dbError(
        db.insert(users).values({ householdId: h.id, email: 'A@B.de', passwordHash: 'x' }),
      ),
    ).toContain('users_email_lowercase_check');
    await db.insert(users).values({ householdId: h.id, email: 'a@b.de', passwordHash: 'x' });
    expect(
      await dbError(
        db.insert(users).values({ householdId: h.id, email: 'a@b.de', passwordHash: 'y' }),
      ),
    ).toContain('users_email_unique');
  });
});

describe('Lebensmittel', () => {
  it('Bezugsgröße nur g oder ml', async () => {
    expect(await dbError(newFood('Mehl', { baseUnit: 'kg' }))).toContain('foods_base_unit_check');
  });

  it('Dichte, Ernährungsformen, Saisonmonate und Referenzpreis werden geprüft', async () => {
    expect(await dbError(newFood('A', { densityGPerMl: '0' }))).toContain('foods_density_check');
    expect(await dbError(newFood('B', { dietFlags: ['paleo'] }))).toContain(
      'foods_diet_flags_check',
    );
    expect(await dbError(newFood('C', { seasonMonths: [0, 13] }))).toContain(
      'foods_season_months_check',
    );
    expect(await dbError(newFood('D', { referencePriceCentsPerK: '-1' }))).toContain(
      'foods_reference_price_check',
    );
    const ok = await newFood('E', {
      dietFlags: ['vegetarian', 'vegan'],
      seasonMonths: [6, 7, 8],
      densityGPerMl: '0.910',
    });
    expect(ok.dietFlags).toEqual(['vegetarian', 'vegan']);
  });

  it('Umrechnungen: nur bekannte Einheiten, positiv, eine je Lebensmittel und Einheit', async () => {
    const f = await newFood('Petersilie');
    expect(
      await dbError(
        db.insert(foodUnitConversions).values({ foodId: f.id, unit: 'handtuch', baseAmount: '1' }),
      ),
    ).toContain('food_unit_conversions_unit_check');
    expect(
      await dbError(
        db.insert(foodUnitConversions).values({ foodId: f.id, unit: 'bund', baseAmount: '0' }),
      ),
    ).toContain('food_unit_conversions_amount_check');
    await db.insert(foodUnitConversions).values({ foodId: f.id, unit: 'bund', baseAmount: '30' });
    expect(
      await dbError(
        db.insert(foodUnitConversions).values({ foodId: f.id, unit: 'bund', baseAmount: '40' }),
      ),
    ).toContain('food_unit_conversions_food_unit_unique');
  });

  it('Aliase sind je Lebensmittel eindeutig und werden mit dem Lebensmittel gelöscht', async () => {
    const f = await newFood('Hähnchenbrust');
    await db.insert(foodAliases).values({ foodId: f.id, alias: 'Hühnerbrust' });
    expect(
      await dbError(db.insert(foodAliases).values({ foodId: f.id, alias: 'Hühnerbrust' })),
    ).toContain('food_aliases_food_household_alias_unique');
    await db.delete(foods).where(eq(foods.id, f.id));
    expect(await db.select().from(foodAliases)).toHaveLength(0);
  });

  it('unscharfe Suche über pg_trgm findet ähnliche Namen', async () => {
    await newFood('Hähnchenbrustfilet');
    await newFood('Magerquark');
    const rows = await db.execute(
      sql`select name from foods where name % 'Hähnchenbrust' order by similarity(name, 'Hähnchenbrust') desc`,
    );
    expect(rows.map((r) => r.name)).toEqual(['Hähnchenbrustfilet']);
  });
});

describe('Nährwerte', () => {
  it('genau eines von Lebensmittel und Produkt muss gesetzt sein', async () => {
    const f = await newFood();
    const [p] = await db
      .insert(foodProducts)
      .values({ foodId: f.id, name: 'REWE Magerquark', packageSize: '500' })
      .returning();
    const src = await sourceId();
    const base = { nutrientCode: 'protein', per100: '12.1', sourceId: src };
    expect(
      await dbError(db.insert(foodNutrients).values({ ...base, foodId: f.id, productId: p!.id })),
    ).toContain('food_nutrients_target_check');
    expect(await dbError(db.insert(foodNutrients).values(base))).toContain(
      'food_nutrients_target_check',
    );
    await db.insert(foodNutrients).values({ ...base, foodId: f.id });
    await db.insert(foodNutrients).values({ ...base, productId: p!.id });
  });

  it('pro Ziel, Nährstoff und Quelle nur ein Wert (auch bei NULL im anderen Ziel)', async () => {
    const f = await newFood();
    const src = await sourceId();
    const row = { foodId: f.id, nutrientCode: 'protein', per100: '12.1', sourceId: src };
    await db.insert(foodNutrients).values(row);
    expect(await dbError(db.insert(foodNutrients).values(row))).toContain('food_nutrients_unique');
    // andere Quelle für denselben Nährstoff ist erlaubt (Herkunft bleibt erhalten)
    await db.insert(foodNutrients).values({ ...row, sourceId: await sourceId('off') });
  });

  it('negative Werte und unbekannte Nährstoffe werden abgelehnt', async () => {
    const f = await newFood();
    const src = await sourceId();
    expect(
      await dbError(
        db
          .insert(foodNutrients)
          .values({ foodId: f.id, nutrientCode: 'protein', per100: '-1', sourceId: src }),
      ),
    ).toContain('food_nutrients_value_check');
    expect(
      await dbError(
        db
          .insert(foodNutrients)
          .values({ foodId: f.id, nutrientCode: 'vitamin_x', per100: '1', sourceId: src }),
      ),
    ).toContain('food_nutrients_nutrient_code_nutrient_definitions_code_fk');
  });
});

describe('Produkte und Preise', () => {
  async function product(ean: string | null = null) {
    const f = await newFood();
    const [p] = await db
      .insert(foodProducts)
      .values({ foodId: f.id, name: 'REWE Beste Wahl Magerquark', packageSize: '500', ean })
      .returning();
    return p!;
  }

  it('EAN: Format wird geprüft, mehrere Produkte ohne EAN sind erlaubt, Duplikate nicht', async () => {
    expect(await dbError(product('12ab'))).toContain('food_products_ean_check');
    await product(null);
    await product(null);
    await product('4337256123456');
    expect(await dbError(product('4337256123456'))).toContain('food_products_ean_unique');
  });

  it('Packungsgröße muss positiv sein', async () => {
    const f = await newFood();
    expect(
      await dbError(db.insert(foodProducts).values({ foodId: f.id, name: 'X', packageSize: '0' })),
    ).toContain('food_products_package_size_check');
  });

  it('berechnet den Grundpreis aus Preis und Packungsgröße', async () => {
    const p = await product();
    const [a] = await db
      .insert(productPrices)
      .values({
        productId: p.id,
        priceCents: 129,
        packageSize: '500',
        observedOn: '2026-12-02',
        kind: 'purchase',
      })
      .returning();
    const [b] = await db
      .insert(productPrices)
      .values({
        productId: p.id,
        priceCents: 129,
        packageSize: '400',
        observedOn: '2026-12-10',
        kind: 'purchase',
      })
      .returning();
    expect(Number(a!.unitPriceCentsPerK)).toBe(258);
    expect(Number(b!.unitPriceCentsPerK)).toBe(322.5); // Shrinkflation sichtbar
  });

  it('Preise sind append-only: UPDATE wird abgelehnt', async () => {
    const p = await product();
    const [row] = await db
      .insert(productPrices)
      .values({
        productId: p.id,
        priceCents: 129,
        packageSize: '500',
        observedOn: '2026-12-02',
        kind: 'purchase',
      })
      .returning();
    expect(
      await dbError(
        db.update(productPrices).set({ priceCents: 1 }).where(eq(productPrices.id, row!.id)),
      ),
    ).toContain('append-only');
  });

  it('Preis, Art und Packungsgröße werden geprüft', async () => {
    const p = await product();
    const v = {
      productId: p.id,
      priceCents: 100,
      packageSize: '500',
      observedOn: '2026-12-02',
      kind: 'purchase',
    };
    expect(await dbError(db.insert(productPrices).values({ ...v, priceCents: -1 }))).toContain(
      'product_prices_price_check',
    );
    expect(await dbError(db.insert(productPrices).values({ ...v, packageSize: '0' }))).toContain(
      'product_prices_package_size_check',
    );
    expect(await dbError(db.insert(productPrices).values({ ...v, kind: 'geraten' }))).toContain(
      'product_prices_kind_check',
    );
  });

  it('ein Produkt mit Preisen kann nicht gelöscht werden', async () => {
    const p = await product();
    await db.insert(productPrices).values({
      productId: p.id,
      priceCents: 129,
      packageSize: '500',
      observedOn: '2026-12-02',
      kind: 'purchase',
    });
    expect(await dbError(db.delete(foodProducts).where(eq(foodProducts.id, p.id)))).toContain(
      'foreign key',
    );
  });
});

describe('Rezepte', () => {
  async function newRecipe(over: Partial<typeof recipes.$inferInsert> = {}) {
    const h = await newHousehold();
    const [r] = await db
      .insert(recipes)
      .values({ householdId: h.id, name: 'Reispfanne', servings: '4', ...over })
      .returning();
    return r!;
  }

  it('Portionen, Schwierigkeit, Bewertung und Zeiten werden geprüft', async () => {
    expect(await dbError(newRecipe({ servings: '0' }))).toContain('recipes_servings_check');
    expect(await dbError(newRecipe({ difficulty: 4 }))).toContain('recipes_difficulty_check');
    expect(await dbError(newRecipe({ rating: 6 }))).toContain('recipes_rating_check');
    expect(await dbError(newRecipe({ prepMinutes: -5 }))).toContain('recipes_minutes_check');
    await newRecipe({ difficulty: 1, rating: 5, prepMinutes: 10, totalMinutes: 30 });
  });

  it('Varianten verweisen auf das Ausgangsrezept', async () => {
    const parent = await newRecipe();
    const [variant] = await db
      .insert(recipes)
      .values({
        householdId: parent.householdId,
        name: 'Reispfanne vegetarisch',
        servings: '4',
        parentRecipeId: parent.id,
      })
      .returning();
    expect(variant?.parentRecipeId).toBe(parent.id);
  });

  it('Zutaten: Einheit, Menge und Reihenfolge werden geprüft; Mengen dürfen fehlen', async () => {
    const r = await newRecipe();
    const base = { recipeId: r.id, rawText: '2 EL Olivenöl' };
    expect(
      await dbError(
        db.insert(recipeIngredients).values({ ...base, position: 1, amount: '2', unit: 'schluck' }),
      ),
    ).toContain('recipe_ingredients_unit_check');
    expect(
      await dbError(
        db.insert(recipeIngredients).values({ ...base, position: 1, amount: '-2', unit: 'el' }),
      ),
    ).toContain('recipe_ingredients_amount_check');
    await db.insert(recipeIngredients).values({ ...base, position: 1, amount: '2', unit: 'el' });
    await db.insert(recipeIngredients).values({ recipeId: r.id, rawText: 'Salz', position: 2 }); // nach Geschmack
    expect(await dbError(db.insert(recipeIngredients).values({ ...base, position: 1 }))).toContain(
      'recipe_ingredients_position_unique',
    );
  });

  it('Löschen eines Rezepts entfernt Zutaten und Kennzahlen, ein verwendetes Lebensmittel bleibt geschützt', async () => {
    const r = await newRecipe();
    const f = await newFood('Reis');
    await db.insert(recipeIngredients).values({
      recipeId: r.id,
      position: 1,
      rawText: '200 g Reis',
      foodId: f.id,
      amount: '200',
      unit: 'g',
    });
    await db.insert(recipeMetrics).values({
      recipeId: r.id,
      costStrategy: 'last_purchase',
      calcVersion: 1,
      asOf: '2026-12-14',
      inputsHash: 'abc',
      servings: '4',
      costComplete: true,
      nutritionComplete: true,
      requiredNutritionComplete: true,
      detail: {},
    });
    expect(await dbError(db.delete(foods).where(eq(foods.id, f.id)))).toContain('foreign key');
    await db.delete(recipes).where(eq(recipes.id, r.id));
    expect(await db.select().from(recipeIngredients)).toHaveLength(0);
    expect(await db.select().from(recipeMetrics)).toHaveLength(0);
    await db.delete(foods).where(eq(foods.id, f.id));
  });

  it('Kennzahlen: je Rezept und Strategie genau ein Eintrag, nur bekannte Strategien', async () => {
    const r = await newRecipe();
    const row = {
      recipeId: r.id,
      costStrategy: 'last_purchase',
      calcVersion: 1,
      asOf: '2026-12-14',
      inputsHash: 'abc',
      servings: '4',
      costComplete: false,
      nutritionComplete: false,
      requiredNutritionComplete: false,
      detail: {},
    };
    await db.insert(recipeMetrics).values(row);
    expect(await dbError(db.insert(recipeMetrics).values(row))).toContain(
      'recipe_metrics_recipe_id_cost_strategy_pk',
    );
    expect(
      await dbError(db.insert(recipeMetrics).values({ ...row, costStrategy: 'raten' })),
    ).toContain('recipe_metrics_cost_strategy_check');
    // unbekannte Werte bleiben null, nicht 0
    const [m] = await db.select().from(recipeMetrics).where(eq(recipeMetrics.recipeId, r.id));
    expect(m?.kcalPerServing).toBeNull();
    expect(m?.dietFlags).toEqual([]);
    expect(m?.issues).toEqual([]);
  });

  it('Tags sind je Haushalt eindeutig', async () => {
    const h = await newHousehold();
    await db.insert(tags).values({ householdId: h.id, name: 'schnell' });
    expect(await dbError(db.insert(tags).values({ householdId: h.id, name: 'schnell' }))).toContain(
      'tags_household_name_unique',
    );
  });
});
