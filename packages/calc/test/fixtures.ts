import type { DietFlag, NutrientCode } from '@myfood/shared';
import { dec } from '../src/index.js';
import type { CalcFood, CalcIngredient, PriceObservation, RecipeCalcInput } from '../src/index.js';

export const ASOF = '2026-12-14';

export const purchase = (centsPerK: string, observedOn = '2026-12-02'): PriceObservation => ({
  unitPriceCentsPerK: dec(centsPerK),
  observedOn,
  kind: 'purchase',
  isOffer: false,
});

export function food(over: Partial<CalcFood> & { id: string }): CalcFood {
  return {
    baseUnit: 'g',
    densityGPerMl: null,
    conversions: {},
    nutrients: {},
    dietFlags: [],
    referencePriceCentsPerK: null,
    prices: [],
    ...over,
  };
}

export const nutrients = (v: Partial<Record<NutrientCode, string>>): CalcFood['nutrients'] =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x as string)]));

/** Alle acht Nährwerte pro 100 g, gleichmäßig einfach rechenbar. */
export const fullNutrients = (over: Partial<Record<NutrientCode, string>> = {}) =>
  nutrients({
    energy_kcal: '100',
    protein: '10',
    carbs: '20',
    fat: '5',
    sat_fat: '2',
    fiber: '3',
    sugar: '4',
    salt: '0.5',
    ...over,
  });

export const ing = (
  id: string,
  amount: string | null,
  unit: CalcIngredient['unit'],
  f: CalcFood | null,
  optional = false,
): CalcIngredient => ({
  id,
  amount: amount === null ? null : dec(amount),
  unit,
  optional,
  food: f,
});

export const recipe = (
  ingredients: CalcIngredient[],
  over: Partial<RecipeCalcInput> = {},
): RecipeCalcInput => ({
  servings: dec(4),
  targetServings: dec(4),
  costStrategy: 'last_purchase',
  asOf: ASOF,
  ingredients,
  ...over,
});

export const flags = (...f: DietFlag[]) => f;

/** Das Rechenbeispiel aus dem SDD, Kap. 8 (Preise in Cent pro kg bzw. l). */
export function sddExample() {
  const rice = food({
    id: 'reis',
    name: 'Reis',
    prices: [purchase('179')],
    nutrients: fullNutrients(),
  });
  const chicken = food({
    id: 'huhn',
    name: 'Hähnchen',
    prices: [purchase('899')],
    nutrients: fullNutrients(),
  });
  const pepper = food({
    id: 'paprika',
    name: 'Paprika',
    prices: [purchase('300')],
    nutrients: fullNutrients(),
  });
  const zucchini = food({
    id: 'zucchini',
    name: 'Zucchini',
    prices: [purchase('250')],
    nutrients: fullNutrients(),
  });
  const oil = food({
    id: 'oel',
    name: 'Öl',
    baseUnit: 'ml',
    densityGPerMl: dec('0.91'),
    prices: [purchase('500')],
    nutrients: fullNutrients(),
  });
  return [
    ing('i1', '200', 'g', rice),
    ing('i2', '400', 'g', chicken),
    ing('i3', '200', 'g', pepper),
    ing('i4', '200', 'g', zucchini),
    ing('i5', '20', 'ml', oil),
  ];
}
