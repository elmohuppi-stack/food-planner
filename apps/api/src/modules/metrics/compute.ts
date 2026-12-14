import { createHash } from 'node:crypto';
import { CALC_VERSION, calculateRecipe, type Measure, type RecipeCalcResult } from '@myfood/calc';
import { COST_STRATEGIES, NUTRIENT_CODES } from '@myfood/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { recipeIngredients, recipeMetrics, recipes } from '../../db/schema/index.js';
import { loadCalcRecipes } from './load.js';

export const today = () => new Date().toISOString().slice(0, 10);

const fmt = (d: { toFixed(): string } | null | undefined) => (d ? d.toFixed() : null);
const measure = (m: Measure) => ({ value: fmt(m.value), complete: m.complete });
const nutrientMeasures = (n: RecipeCalcResult['totals']['nutrients']) =>
  Object.fromEntries(NUTRIENT_CODES.map((c) => [c, measure(n[c])]));

/** JSON-taugliche Darstellung eines Berechnungsergebnisses (Dezimalzahlen als Strings). */
export function serializeResult(r: RecipeCalcResult) {
  return {
    scale: r.scale.toFixed(),
    servings: r.servings.toFixed(),
    totals: {
      costCents: measure(r.totals.costCents),
      nutrients: nutrientMeasures(r.totals.nutrients),
    },
    perServing: {
      costCents: measure(r.perServing.costCents),
      nutrients: nutrientMeasures(r.perServing.nutrients),
    },
    perMember: r.perMember?.map((m) => ({
      memberId: m.memberId,
      factor: m.factor.toFixed(),
      costCents: measure(m.costCents),
      nutrients: nutrientMeasures(m.nutrients),
    })),
    derived: {
      proteinPerEuro: fmt(r.derived.proteinPerEuro),
      costPer100gProteinCents: fmt(r.derived.costPer100gProteinCents),
    },
    completeness: r.completeness,
    dietFlags: r.dietFlags,
    issues: r.issues,
    ingredients: r.perIngredient.map((i) => ({
      id: i.id,
      name: i.name ?? null,
      optional: i.optional,
      counted: i.counted,
      baseAmount: fmt(i.baseAmount),
      baseUnit: i.baseUnit,
      costCents: fmt(i.costCents),
      unitPriceCentsPerK: fmt(i.unitPriceCentsPerK),
      priceBasis: i.priceBasis,
      nutrients: Object.fromEntries(Object.entries(i.nutrients).map(([k, v]) => [k, v.toFixed()])),
      issues: i.issues,
    })),
  };
}

/**
 * Berechnet die Kennzahlen der Rezepte für alle Kostenstrategien (Standardportionen) und speichert
 * sie in recipe_metrics. Unveränderte Eingaben (gleicher Hash) werden nicht neu geschrieben.
 */
export async function recomputeRecipes(
  db: Db,
  householdId: string,
  recipeIds: string[],
  asOf: string = today(),
): Promise<void> {
  const loaded = await loadCalcRecipes(db, householdId, recipeIds);
  if (loaded.length === 0) return;
  const existing = await db
    .select({
      recipeId: recipeMetrics.recipeId,
      strategy: recipeMetrics.costStrategy,
      hash: recipeMetrics.inputsHash,
    })
    .from(recipeMetrics)
    .where(
      inArray(
        recipeMetrics.recipeId,
        loaded.map((r) => r.id),
      ),
    );
  const known = new Map(existing.map((e) => [`${e.recipeId}:${e.strategy}`, e.hash]));

  for (const recipe of loaded) {
    for (const strategy of COST_STRATEGIES) {
      const input = {
        servings: recipe.servings,
        targetServings: recipe.servings,
        costStrategy: strategy,
        asOf,
        ingredients: recipe.ingredients,
      };
      const hash = createHash('sha256')
        .update(JSON.stringify({ v: CALC_VERSION, input }))
        .digest('hex');
      if (known.get(`${recipe.id}:${strategy}`) === hash) continue;

      const result = calculateRecipe(input);
      const ps = result.perServing.nutrients;
      // Ohne eine einzige berechenbare Zutat gibt es nichts zu berichten: „unbekannt“ statt „0 €“
      const hasData = result.perIngredient.some((i) => i.counted);
      const v = (m: Measure) => (hasData ? fmt(m.value) : null);
      const values = {
        recipeId: recipe.id,
        costStrategy: strategy,
        calcVersion: CALC_VERSION,
        computedAt: new Date(),
        asOf,
        inputsHash: hash,
        servings: recipe.servings.toFixed(),
        totalCostCents: v(result.totals.costCents),
        costPerServingCents: v(result.perServing.costCents),
        costComplete: hasData && result.completeness.cost,
        kcalPerServing: v(ps.energy_kcal),
        proteinPerServing: v(ps.protein),
        carbsPerServing: v(ps.carbs),
        fatPerServing: v(ps.fat),
        fiberPerServing: v(ps.fiber),
        satFatPerServing: v(ps.sat_fat),
        sugarPerServing: v(ps.sugar),
        saltPerServing: v(ps.salt),
        nutritionComplete: hasData && result.completeness.nutrition,
        requiredNutritionComplete: hasData && result.completeness.requiredNutrition,
        proteinPerEuro: hasData ? fmt(result.derived.proteinPerEuro) : null,
        costPer100gProteinCents: hasData ? fmt(result.derived.costPer100gProteinCents) : null,
        dietFlags: result.dietFlags,
        issues: result.issues,
        detail: serializeResult(result),
      };
      await db
        .insert(recipeMetrics)
        .values(values)
        .onConflictDoUpdate({
          target: [recipeMetrics.recipeId, recipeMetrics.costStrategy],
          set: values,
        });
    }
  }
}

/** Rezepte des Haushalts, die eines der Lebensmittel verwenden. */
export async function recipeIdsUsingFoods(
  db: Db,
  householdId: string,
  foodIds: string[],
): Promise<string[]> {
  if (foodIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ id: recipes.id })
    .from(recipeIngredients)
    .innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
    .where(and(inArray(recipeIngredients.foodId, foodIds), eq(recipes.householdId, householdId)));
  return rows.map((r) => r.id);
}

/** Nach Änderungen an Lebensmittel, Nährwert, Umrechnung oder Preis: betroffene Rezepte neu rechnen. */
export async function recomputeForFoods(db: Db, householdId: string, foodIds: string[]) {
  await recomputeRecipes(db, householdId, await recipeIdsUsingFoods(db, householdId, foodIds));
}

/**
 * Stellt sicher, dass für alle nicht archivierten Rezepte aktuelle Kennzahlen vorliegen:
 * fehlende, veraltete Rechenversion oder anderer Stichtag (Preisfenster ändern sich mit der Zeit).
 */
export async function ensureFreshMetrics(db: Db, householdId: string, asOf: string = today()) {
  const stale = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(
      and(
        eq(recipes.householdId, householdId),
        sql`${recipes.archivedAt} is null`,
        sql`(select count(*) from ${recipeMetrics} m
              where m.recipe_id = ${recipes.id}
                and m.calc_version = ${CALC_VERSION} and m.as_of = ${asOf}) < ${COST_STRATEGIES.length}`,
      ),
    );
  await recomputeRecipes(
    db,
    householdId,
    stale.map((s) => s.id),
    asOf,
  );
}
