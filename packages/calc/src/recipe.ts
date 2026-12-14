import {
  DIET_FLAGS,
  NUTRIENT_CODES,
  REQUIRED_NUTRIENT_CODES,
  type DietFlag,
  type NutrientCode,
} from '@myfood/shared';
import { consumptionCostCents, selectPrice } from './cost.js';
import { dec, type Dec } from './decimal.js';
import {
  divideMeasure,
  emptyContributions,
  mapNutrients,
  nutrientAmount,
  sumMeasure,
  timesMeasure,
} from './nutrition.js';
import { scaleFactor } from './scaling.js';
import { toBase } from './units.js';
import type {
  Breakdown,
  CalcIngredient,
  CalcIssue,
  IngredientResult,
  IssueType,
  MemberResult,
  RecipeCalcInput,
  RecipeCalcResult,
} from './types.js';

/** Bei jeder inhaltlichen Änderung der Rechenlogik erhöhen (recipe_metrics.calc_version). */
export const CALC_VERSION = 1;

const STRUCTURAL: ReadonlySet<IssueType> = new Set<IssueType>([
  'UNASSIGNED_FOOD',
  'MISSING_UNIT',
  'INVALID_AMOUNT',
  'UNCONVERTIBLE',
]);

function evaluateIngredient(
  ing: CalcIngredient,
  scale: Dec,
  input: RecipeCalcInput,
): IngredientResult {
  const label = ing.name ?? ing.food?.name ?? ing.id;
  const counted = !ing.optional && ing.amount !== null;
  const result: IngredientResult = {
    id: ing.id,
    ...(ing.name !== undefined ? { name: ing.name } : {}),
    optional: ing.optional,
    counted,
    baseAmount: null,
    baseUnit: null,
    costCents: null,
    unitPriceCentsPerK: null,
    priceBasis: null,
    nutrients: {},
    issues: [],
  };
  const issue = (type: IssueType, message: string, nutrient?: NutrientCode) =>
    result.issues.push({
      ingredientId: ing.id,
      type,
      blocking: counted,
      message,
      ...(nutrient ? { nutrient } : {}),
    });

  // „nach Geschmack“: bewusst ohne Menge, kein Fehler.
  if (ing.amount === null) return result;

  if (!ing.food) {
    issue('UNASSIGNED_FOOD', `„${label}“ ist noch keinem Lebensmittel zugeordnet.`);
    return result;
  }
  if (!ing.unit) {
    issue('MISSING_UNIT', `Bei „${label}“ fehlt die Einheit.`);
    return result;
  }

  const converted = toBase(ing.amount, ing.unit, ing.food);
  if (!converted.ok) {
    issue(
      converted.code === 'INVALID_AMOUNT' ? 'INVALID_AMOUNT' : 'UNCONVERTIBLE',
      `„${label}“: ${converted.message}`,
    );
    return result;
  }

  const baseAmount = converted.amount.times(scale);
  result.baseAmount = baseAmount;
  result.baseUnit = converted.baseUnit;

  for (const code of NUTRIENT_CODES) {
    const per100 = ing.food.nutrients[code];
    if (per100 === undefined) {
      issue('NUTRIENT_MISSING', `Bei „${label}“ fehlt der Nährwert ${code}.`, code);
    } else {
      result.nutrients[code] = nutrientAmount(baseAmount, per100);
    }
  }

  const price = selectPrice(ing.food, input.costStrategy, input.asOf);
  if (!price) {
    issue('PRICE_MISSING', `Für „${label}“ ist kein Preis bekannt.`);
  } else {
    result.unitPriceCentsPerK = price.unitPriceCentsPerK;
    result.priceBasis = price.basis;
    result.costCents = consumptionCostCents(baseAmount, price.unitPriceCentsPerK);
  }
  return result;
}

function dietFlagsOf(ingredients: readonly CalcIngredient[]): DietFlag[] {
  if (ingredients.length === 0) return [];
  // Eine Zutat ohne Lebensmittel ist unbekannt: dann darf keine Ernährungsform behauptet werden.
  if (ingredients.some((i) => i.food === null)) return [];
  return DIET_FLAGS.filter((flag) => ingredients.every((i) => i.food?.dietFlags.includes(flag)));
}

/**
 * Berechnet Mengen, Kosten und Nährwerte eines Rezepts für `targetServings` Portionen.
 *
 * Reine Funktion: gleiche Eingabe (inklusive Stichtag `asOf`) ergibt immer dasselbe Ergebnis.
 * Fehlende Daten werden nie als 0 gerechnet: Es gibt Issues, und betroffene Werte sind
 * als unvollständig (`complete: false`, Mindestwert) oder unbekannt (`value: null`) markiert.
 * Optionale Zutaten und Zutaten ohne Menge zählen nicht in die Summen.
 */
export function calculateRecipe(input: RecipeCalcInput): RecipeCalcResult {
  const scale = scaleFactor(input.servings, input.targetServings);
  const target = dec(input.targetServings);

  const perIngredient = input.ingredients.map((ing) => evaluateIngredient(ing, scale, input));
  const countedResults = perIngredient.filter((r) => r.counted);
  const issues: CalcIssue[] = perIngredient.flatMap((r) => r.issues);
  const blocking = issues.filter((i) => i.blocking);

  const structuralBlocked = blocking.some((i) => STRUCTURAL.has(i.type));
  const costComplete = !structuralBlocked && !blocking.some((i) => i.type === 'PRICE_MISSING');

  const costParts = countedResults.flatMap((r) => (r.costCents ? [r.costCents] : []));
  const contributions = emptyContributions();
  for (const r of countedResults) {
    for (const code of NUTRIENT_CODES) {
      const v = r.nutrients[code];
      if (v) contributions[code].push(v);
    }
  }

  const totals: Breakdown = {
    costCents: sumMeasure(costParts, costComplete),
    nutrients: {} as Breakdown['nutrients'],
  };
  for (const code of NUTRIENT_CODES) {
    const complete =
      !structuralBlocked &&
      !blocking.some((i) => i.type === 'NUTRIENT_MISSING' && i.nutrient === code);
    totals.nutrients[code] = sumMeasure(contributions[code], complete);
  }

  const perServing: Breakdown = {
    costCents: divideMeasure(totals.costCents, target),
    nutrients: mapNutrients(totals.nutrients, (m) => divideMeasure(m, target)),
  };

  const perMember: MemberResult[] | undefined = input.members?.map((m) => {
    const factor = dec(m.portionFactor);
    if (!factor.isFinite() || !factor.gt(0)) {
      throw new RangeError(`portionFactor von „${m.name ?? m.id}“ muss größer als 0 sein.`);
    }
    return {
      memberId: m.id,
      factor,
      costCents: timesMeasure(perServing.costCents, factor),
      nutrients: mapNutrients(perServing.nutrients, (x) => timesMeasure(x, factor)),
    };
  });

  const protein = perServing.nutrients.protein;
  const cost = perServing.costCents;
  const bothKnown =
    protein.complete && cost.complete && protein.value !== null && cost.value !== null;
  const derived = {
    proteinPerEuro:
      bothKnown && cost.value!.gt(0) ? protein.value!.div(cost.value!.div(100)) : null,
    costPer100gProteinCents:
      bothKnown && protein.value!.gt(0) ? cost.value!.div(protein.value!).times(100) : null,
  };

  const nutritionComplete = NUTRIENT_CODES.every((c) => totals.nutrients[c].complete);
  const requiredComplete = REQUIRED_NUTRIENT_CODES.every((c) => totals.nutrients[c].complete);

  return {
    scale,
    servings: target,
    perIngredient,
    totals,
    perServing,
    ...(perMember ? { perMember } : {}),
    derived,
    completeness: {
      cost: costComplete,
      nutrition: nutritionComplete,
      requiredNutrition: requiredComplete,
    },
    dietFlags: dietFlagsOf(input.ingredients),
    issues,
  };
}
