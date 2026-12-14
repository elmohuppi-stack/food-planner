import { asc, eq, inArray, isNull, and, or } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.js';
import {
  foodAliases,
  foodCategories,
  foodNutrients,
  foodProducts,
  foodUnitConversions,
  foods,
  householdMembers,
  households,
  nutritionSources,
  productPrices,
  recipeCategories,
  recipeCategoryLinks,
  recipeCookLog,
  recipeIngredients,
  recipeSteps,
  recipeTagLinks,
  recipes,
  stores,
  tags,
} from '../../db/schema/index.js';

export const EXPORT_VERSION = 1;

const num = (v: string | null) => (v === null ? null : Number(v));
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Komplettexport des Haushalts (SDD 18): alle selbst erfassten Daten als lesbares JSON.
 * Enthält bewusst keine Benutzerkonten, Passwort-Hashes oder Sitzungen. Berechnete Kennzahlen
 * fehlen ebenfalls: Sie entstehen beim Import aus den Rohdaten neu. Bilddateien liegen im
 * Upload-Ordner und gehören ins Datei-Backup (docs/betrieb.md).
 */
export async function buildExport(db: Db, householdId: string) {
  const [household] = await db.select().from(households).where(eq(households.id, householdId));
  const members = await db
    .select()
    .from(householdMembers)
    .where(eq(householdMembers.householdId, householdId))
    .orderBy(asc(householdMembers.sortOrder), asc(householdMembers.createdAt));
  const storeRows = await db
    .select()
    .from(stores)
    .where(eq(stores.householdId, householdId))
    .orderBy(asc(stores.name));

  const ownFoods = await db
    .select()
    .from(foods)
    .where(eq(foods.householdId, householdId))
    .orderBy(asc(foods.name));
  const recipeRows = await db
    .select()
    .from(recipes)
    .where(eq(recipes.householdId, householdId))
    .orderBy(asc(recipes.name));
  const recipeIds = recipeRows.map((r) => r.id);
  const ingredientRows = recipeIds.length
    ? await db
        .select()
        .from(recipeIngredients)
        .where(inArray(recipeIngredients.recipeId, recipeIds))
        .orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.position))
    : [];

  // Globale Lebensmittel (z. B. BLS), die Rezepte oder Produkte verwenden: nur Verweis, kein Datensatz
  const productRows = await db
    .select()
    .from(foodProducts)
    .where(eq(foodProducts.householdId, householdId))
    .orderBy(asc(foodProducts.name));
  const ownFoodIds = new Set(ownFoods.map((f) => f.id));
  const usedFoodIds = new Set([
    ...ingredientRows.flatMap((i) => (i.foodId ? [i.foodId] : [])),
    ...productRows.map((p) => p.foodId),
  ]);
  const globalIds = [...usedFoodIds].filter((id) => !ownFoodIds.has(id));
  const globalFoods = globalIds.length
    ? await db
        .select({ id: foods.id, name: foods.name, blsCode: foods.blsCode })
        .from(foods)
        .where(and(inArray(foods.id, globalIds), isNull(foods.householdId)))
    : [];

  const foodIds = ownFoods.map((f) => f.id);
  const [conversions, aliases, nutrients, productNutrients, prices] = await Promise.all([
    foodIds.length
      ? db.select().from(foodUnitConversions).where(inArray(foodUnitConversions.foodId, foodIds))
      : [],
    // Aliase des Haushalts, auch an globalen Lebensmitteln
    db
      .select({
        id: foodAliases.id,
        foodId: foodAliases.foodId,
        alias: foodAliases.alias,
        foodHouseholdId: foods.householdId,
        aliasHouseholdId: foodAliases.householdId,
      })
      .from(foodAliases)
      .innerJoin(foods, eq(foods.id, foodAliases.foodId))
      .where(
        or(
          eq(foodAliases.householdId, householdId),
          and(isNull(foodAliases.householdId), eq(foods.householdId, householdId)),
        ),
      ),
    foodIds.length
      ? db
          .select({
            foodId: foodNutrients.foodId,
            code: foodNutrients.nutrientCode,
            per100: foodNutrients.per100,
            source: nutritionSources.code,
            retrievedAt: foodNutrients.retrievedAt,
          })
          .from(foodNutrients)
          .innerJoin(nutritionSources, eq(nutritionSources.id, foodNutrients.sourceId))
          .where(inArray(foodNutrients.foodId, foodIds))
      : [],
    productRows.length
      ? db
          .select({
            productId: foodNutrients.productId,
            code: foodNutrients.nutrientCode,
            per100: foodNutrients.per100,
            source: nutritionSources.code,
            retrievedAt: foodNutrients.retrievedAt,
          })
          .from(foodNutrients)
          .innerJoin(nutritionSources, eq(nutritionSources.id, foodNutrients.sourceId))
          .where(
            inArray(
              foodNutrients.productId,
              productRows.map((p) => p.id),
            ),
          )
      : [],
    productRows.length
      ? db
          .select()
          .from(productPrices)
          .where(
            inArray(
              productPrices.productId,
              productRows.map((p) => p.id),
            ),
          )
          .orderBy(asc(productPrices.observedOn), asc(productPrices.createdAt))
      : [],
  ]);

  const [steps, links, tagLinks, cookLog, foodCats] = await Promise.all([
    recipeIds.length
      ? db
          .select()
          .from(recipeSteps)
          .where(inArray(recipeSteps.recipeId, recipeIds))
          .orderBy(asc(recipeSteps.position))
      : [],
    recipeIds.length
      ? db
          .select({ recipeId: recipeCategoryLinks.recipeId, name: recipeCategories.name })
          .from(recipeCategoryLinks)
          .innerJoin(recipeCategories, eq(recipeCategories.id, recipeCategoryLinks.categoryId))
          .where(inArray(recipeCategoryLinks.recipeId, recipeIds))
      : [],
    recipeIds.length
      ? db
          .select({ recipeId: recipeTagLinks.recipeId, name: tags.name })
          .from(recipeTagLinks)
          .innerJoin(tags, eq(tags.id, recipeTagLinks.tagId))
          .where(inArray(recipeTagLinks.recipeId, recipeIds))
      : [],
    recipeIds.length
      ? db
          .select()
          .from(recipeCookLog)
          .where(inArray(recipeCookLog.recipeId, recipeIds))
          .orderBy(asc(recipeCookLog.cookedOn), asc(recipeCookLog.createdAt))
      : [],
    db.select().from(foodCategories),
  ]);
  const foodCategoryName = new Map(foodCats.map((c) => [c.id, c.name]));

  const sorted = <T extends { code: string }>(rows: T[]) =>
    [...rows].sort((a, b) => a.code.localeCompare(b.code));

  return {
    exportVersion: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    note: 'Enthält keine Benutzerkonten, Passwörter oder berechneten Kennzahlen. Bilddateien liegen im Upload-Ordner.',
    household: {
      name: household!.name,
      defaultCostStrategy: household!.defaultCostStrategy,
    },
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      portionFactor: Number(m.portionFactor),
      sortOrder: m.sortOrder,
      active: m.active,
    })),
    stores: storeRows.map((s) => ({ id: s.id, name: s.name, chain: s.chain })),
    foods: ownFoods.map((f) => ({
      id: f.id,
      name: f.name,
      category: f.categoryId ? (foodCategoryName.get(f.categoryId) ?? null) : null,
      baseUnit: f.baseUnit,
      densityGPerMl: num(f.densityGPerMl),
      dietFlags: f.dietFlags,
      seasonMonths: f.seasonMonths,
      referencePriceCentsPerK: f.referencePriceCentsPerK,
      isBasic: f.isBasic,
      notes: f.notes,
      conversions: conversions
        .filter((c) => c.foodId === f.id)
        .map((c) => ({ unit: c.unit, baseAmount: Number(c.baseAmount), source: c.source }))
        .sort((a, b) => a.unit.localeCompare(b.unit)),
      nutrients: sorted(
        nutrients
          .filter((n) => n.foodId === f.id)
          .map((n) => ({
            code: n.code,
            per100: Number(n.per100),
            source: n.source,
            retrievedAt: iso(n.retrievedAt),
          })),
      ),
    })),
    /** Verweise auf globale Lebensmittel, die vom Haushalt verwendet werden */
    referencedGlobalFoods: globalFoods,
    aliases: aliases
      .map((a) => ({ foodId: a.foodId, alias: a.alias }))
      .sort((a, b) => a.alias.localeCompare(b.alias)),
    products: productRows.map((p) => ({
      id: p.id,
      foodId: p.foodId,
      name: p.name,
      brand: p.brand,
      packageSize: Number(p.packageSize),
      ean: p.ean,
      source: p.source,
      retrievedAt: iso(p.retrievedAt),
      nutrients: sorted(
        productNutrients
          .filter((n) => n.productId === p.id)
          .map((n) => ({
            code: n.code,
            per100: Number(n.per100),
            source: n.source,
            retrievedAt: iso(n.retrievedAt),
          })),
      ),
      prices: prices
        .filter((x) => x.productId === p.id)
        .map((x) => ({
          priceCents: x.priceCents,
          packageSize: Number(x.packageSize),
          storeId: x.storeId,
          observedOn: x.observedOn,
          kind: x.kind,
          isOffer: x.isOffer,
        })),
    })),
    recipes: recipeRows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      servings: Number(r.servings),
      prepMinutes: r.prepMinutes,
      totalMinutes: r.totalMinutes,
      difficulty: r.difficulty,
      rating: r.rating,
      isFavorite: r.isFavorite,
      notes: r.notes,
      sourceUrl: r.sourceUrl,
      lastCookedOn: r.lastCookedOn,
      archived: r.archivedAt !== null,
      hasImage: r.imagePath !== null,
      categories: links
        .filter((l) => l.recipeId === r.id)
        .map((l) => l.name)
        .sort(),
      tags: tagLinks
        .filter((l) => l.recipeId === r.id)
        .map((l) => l.name)
        .sort(),
      ingredients: ingredientRows
        .filter((i) => i.recipeId === r.id)
        .map((i) => ({
          position: i.position,
          groupLabel: i.groupLabel,
          rawText: i.rawText,
          foodId: i.foodId,
          amount: num(i.amount),
          unit: i.unit,
          preparation: i.preparation,
          optional: i.optional,
        })),
      steps: steps
        .filter((s) => s.recipeId === r.id)
        .map((s) => ({ position: s.position, text: s.text })),
      cookLog: cookLog
        .filter((c) => c.recipeId === r.id)
        .map((c) => ({
          cookedOn: c.cookedOn,
          servings: Number(c.servings),
          note: c.note,
        })),
    })),
  };
}

export function registerExport(app: FastifyInstance, { db }: { db: Db }) {
  app.get('/api/v1/export', async (req: FastifyRequest, reply) => {
    const data = await buildExport(db, req.auth!.household.id);
    const day = data.exportedAt.slice(0, 10);
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header('content-disposition', `attachment; filename="myfood-export-${day}.json"`)
      .header('cache-control', 'no-store')
      .send(JSON.stringify(data, null, 2));
  });
}
