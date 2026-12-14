import {
  DIET_FLAGS,
  isUnitCode,
  NUTRIENT_CODES,
  type DietFlag,
  type NutrientCode,
  type UnitCode,
} from '@myfood/shared';
import {
  dec,
  type CalcFood,
  type CalcIngredient,
  type Dec,
  type PriceObservation,
} from '@myfood/calc';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import {
  foodNutrients,
  foodProducts,
  foodUnitConversions,
  foods,
  nutritionSources,
  productPrices,
  recipeIngredients,
  recipes,
} from '../../db/schema/index.js';

export interface LoadedRecipe {
  id: string;
  servings: Dec;
  ingredients: CalcIngredient[];
}

const isDietFlag = (v: string): v is DietFlag => (DIET_FLAGS as readonly string[]).includes(v);
const isNutrient = (v: string): v is NutrientCode =>
  (NUTRIENT_CODES as readonly string[]).includes(v);

/** Lädt Lebensmitteldaten, Preise und Umrechnungen im Format von @myfood/calc. */
export async function loadCalcFoods(
  db: Db,
  householdId: string,
  ids: string[],
): Promise<Map<string, CalcFood>> {
  const foodIds = [...new Set(ids)];
  const foodMap = new Map<string, CalcFood>();
  if (foodIds.length > 0) {
    const [foodRows, conversionRows, nutrientRows, priceRows] = await Promise.all([
      db.select().from(foods).where(inArray(foods.id, foodIds)),
      db.select().from(foodUnitConversions).where(inArray(foodUnitConversions.foodId, foodIds)),
      db
        .select({
          foodId: foodNutrients.foodId,
          code: foodNutrients.nutrientCode,
          per100: foodNutrients.per100,
          rank: nutritionSources.qualityRank,
        })
        .from(foodNutrients)
        .innerJoin(nutritionSources, eq(nutritionSources.id, foodNutrients.sourceId))
        .where(inArray(foodNutrients.foodId, foodIds)),
      db
        .select({
          foodId: foodProducts.foodId,
          unitPrice: productPrices.unitPriceCentsPerK,
          observedOn: productPrices.observedOn,
          kind: productPrices.kind,
          isOffer: productPrices.isOffer,
        })
        .from(productPrices)
        .innerJoin(foodProducts, eq(foodProducts.id, productPrices.productId))
        .where(
          and(inArray(foodProducts.foodId, foodIds), eq(foodProducts.householdId, householdId)),
        ),
    ]);

    // je Lebensmittel und Nährwert gewinnt die Quelle mit dem niedrigsten quality_rank
    const bestNutrient = new Map<string, { rank: number; value: Dec }>();
    for (const n of nutrientRows) {
      if (!n.foodId || !isNutrient(n.code)) continue;
      const key = `${n.foodId}:${n.code}`;
      const cur = bestNutrient.get(key);
      if (!cur || n.rank < cur.rank) bestNutrient.set(key, { rank: n.rank, value: dec(n.per100) });
    }

    for (const f of foodRows) {
      const conversions: Partial<Record<UnitCode, Dec>> = {};
      for (const c of conversionRows) {
        if (c.foodId === f.id && isUnitCode(c.unit)) conversions[c.unit] = dec(c.baseAmount);
      }
      const nutrients: Partial<Record<NutrientCode, Dec>> = {};
      for (const code of NUTRIENT_CODES) {
        const hit = bestNutrient.get(`${f.id}:${code}`);
        if (hit) nutrients[code] = hit.value;
      }
      const prices: PriceObservation[] = priceRows
        .filter((p) => p.foodId === f.id && p.unitPrice !== null)
        .map((p) => ({
          unitPriceCentsPerK: dec(p.unitPrice!),
          observedOn: p.observedOn,
          kind: p.kind as PriceObservation['kind'],
          isOffer: p.isOffer,
        }));
      foodMap.set(f.id, {
        id: f.id,
        name: f.name,
        baseUnit: f.baseUnit as 'g' | 'ml',
        densityGPerMl: f.densityGPerMl === null ? null : dec(f.densityGPerMl),
        conversions,
        nutrients,
        dietFlags: f.dietFlags.filter(isDietFlag),
        referencePriceCentsPerK:
          f.referencePriceCentsPerK === null ? null : dec(f.referencePriceCentsPerK),
        prices,
      });
    }
  }
  return foodMap;
}

/** Lädt Rezepte samt Lebensmitteldaten, Preisen und Umrechnungen im Format von @myfood/calc. */
export async function loadCalcRecipes(
  db: Db,
  householdId: string,
  recipeIds: string[],
): Promise<LoadedRecipe[]> {
  if (recipeIds.length === 0) return [];
  const recipeRows = await db
    .select({ id: recipes.id, servings: recipes.servings })
    .from(recipes)
    .where(and(inArray(recipes.id, recipeIds), eq(recipes.householdId, householdId)));
  if (recipeRows.length === 0) return [];
  const ingredientRows = await db
    .select()
    .from(recipeIngredients)
    .where(
      inArray(
        recipeIngredients.recipeId,
        recipeRows.map((r) => r.id),
      ),
    )
    .orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.position));

  const foodMap = await loadCalcFoods(
    db,
    householdId,
    ingredientRows.flatMap((i) => (i.foodId ? [i.foodId] : [])),
  );

  return recipeRows.map((r) => ({
    id: r.id,
    servings: dec(r.servings),
    ingredients: ingredientRows
      .filter((i) => i.recipeId === r.id)
      .map((i): CalcIngredient => {
        const food = i.foodId ? (foodMap.get(i.foodId) ?? null) : null;
        return {
          id: i.id,
          name: food?.name ?? i.rawText,
          amount: i.amount === null ? null : dec(i.amount),
          unit: i.unit && isUnitCode(i.unit) ? i.unit : null,
          optional: i.optional,
          food,
        };
      }),
  }));
}
