import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { COST_STRATEGIES } from '@myfood/shared';
import { oneOf } from './common.js';
import { recipes } from './recipes.js';

const cost = (name: string) => numeric(name, { precision: 14, scale: 4 });
const nutrient = (name: string) => numeric(name, { precision: 12, scale: 3 });

/**
 * Gespeicherte Berechnungsergebnisse je Rezept und Kostenstrategie. Grundlage für Filter und
 * Sortierung der Rezeptübersicht. Werte sind Ergebnisse von calculateRecipe (packages/calc)
 * für die Standardportionen; null = unbekannt, *_complete = false bedeutet Mindestwert.
 */
export const recipeMetrics = pgTable(
  'recipe_metrics',
  {
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    costStrategy: text('cost_strategy').notNull(),
    calcVersion: integer('calc_version').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
    /** Stichtag der Berechnung (asOf) */
    asOf: text('as_of').notNull(),
    /** Hash der Eingabedaten: gleicher Hash, gleiches Ergebnis */
    inputsHash: text('inputs_hash').notNull(),
    servings: numeric('servings', { precision: 5, scale: 2 }).notNull(),

    totalCostCents: cost('total_cost_cents'),
    costPerServingCents: cost('cost_per_serving_cents'),
    costComplete: boolean('cost_complete').notNull(),

    kcalPerServing: nutrient('kcal_per_serving'),
    proteinPerServing: nutrient('protein_per_serving'),
    carbsPerServing: nutrient('carbs_per_serving'),
    fatPerServing: nutrient('fat_per_serving'),
    fiberPerServing: nutrient('fiber_per_serving'),
    satFatPerServing: nutrient('sat_fat_per_serving'),
    sugarPerServing: nutrient('sugar_per_serving'),
    saltPerServing: nutrient('salt_per_serving'),
    /** alle acht Nährwerte vollständig */
    nutritionComplete: boolean('nutrition_complete').notNull(),
    /** kcal, Eiweiß, Kohlenhydrate, Fett vollständig */
    requiredNutritionComplete: boolean('required_nutrition_complete').notNull(),

    proteinPerEuro: nutrient('protein_per_euro'),
    costPer100gProteinCents: cost('cost_per_100g_protein_cents'),

    dietFlags: text('diet_flags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    issues: jsonb('issues')
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Aufschlüsselung je Zutat für die Detailansicht */
    detail: jsonb('detail').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.recipeId, t.costStrategy] }),
    check('recipe_metrics_cost_strategy_check', oneOf(t.costStrategy, COST_STRATEGIES)),
    index('recipe_metrics_cost_idx').on(t.costStrategy, t.costPerServingCents),
    index('recipe_metrics_protein_idx').on(t.costStrategy, t.proteinPerServing),
    index('recipe_metrics_kcal_idx').on(t.costStrategy, t.kcalPerServing),
  ],
);
