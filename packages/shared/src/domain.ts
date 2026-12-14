/** Gemeinsame Aufzählungen für Berechnung, API und Datenbank (docs/implementation-plan.md, Kap. 5 und 6). */

export const NUTRIENT_CODES = [
  'energy_kcal',
  'protein',
  'carbs',
  'fat',
  'sat_fat',
  'fiber',
  'sugar',
  'salt',
] as const;
export type NutrientCode = (typeof NUTRIENT_CODES)[number];

/** Pflichtwerte nach SDD 7.1; für sie gilt eine eigene Vollständigkeitsangabe. */
export const REQUIRED_NUTRIENT_CODES = ['energy_kcal', 'protein', 'carbs', 'fat'] as const;

export const DIET_FLAGS = ['vegetarian', 'vegan', 'gluten_free', 'lactose_free'] as const;
export type DietFlag = (typeof DIET_FLAGS)[number];

export const COST_STRATEGIES = ['last_purchase', 'cheapest', 'average', 'reference'] as const;
export type CostStrategy = (typeof COST_STRATEGIES)[number];

export const PRICE_KINDS = ['purchase', 'receipt', 'manual', 'open_prices', 'other'] as const;
export type PriceKind = (typeof PRICE_KINDS)[number];
