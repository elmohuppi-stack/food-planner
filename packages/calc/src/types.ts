import type {
  BaseUnit,
  CostStrategy,
  DietFlag,
  NutrientCode,
  PriceKind,
  UnitCode,
} from '@myfood/shared';
import type { Dec } from './decimal.js';
import type { ConvertibleFood } from './units.js';

/** Eine beobachtete Preisangabe, bereits als Grundpreis in Cent pro kg bzw. l. */
export interface PriceObservation {
  unitPriceCentsPerK: Dec;
  /** ISO-Datum JJJJ-MM-TT */
  observedOn: string;
  kind: PriceKind;
  isOffer: boolean;
}

export interface CalcFood extends ConvertibleFood {
  id: string;
  name?: string;
  /** Nährwerte pro 100 g bzw. 100 ml; ein fehlender Schlüssel heißt „unbekannt“, nie 0 */
  nutrients: Partial<Record<NutrientCode, Dec>>;
  dietFlags: readonly DietFlag[];
  /** Referenzpreis in Cent pro kg bzw. l */
  referencePriceCentsPerK: Dec | null;
  prices: readonly PriceObservation[];
}

export interface CalcIngredient {
  id: string;
  name?: string;
  /** null bei „nach Geschmack“: wird weder berechnet noch als Fehler gemeldet */
  amount: Dec | null;
  unit: UnitCode | null;
  optional: boolean;
  /** null = noch keinem Lebensmittel zugeordnet */
  food: CalcFood | null;
}

export interface CalcMember {
  id: string;
  name?: string;
  portionFactor: Dec;
}

export interface RecipeCalcInput {
  /** Standardportionen, für die das Rezept geschrieben ist */
  servings: Dec;
  /** Portionen, für die gerechnet wird (Portionsrechner) */
  targetServings: Dec;
  costStrategy: CostStrategy;
  /** Stichtag JJJJ-MM-TT. Macht die Berechnung reproduzierbar (keine Systemuhr). */
  asOf: string;
  ingredients: readonly CalcIngredient[];
  members?: readonly CalcMember[];
}

export type IssueType =
  | 'UNASSIGNED_FOOD'
  | 'MISSING_UNIT'
  | 'INVALID_AMOUNT'
  | 'UNCONVERTIBLE'
  | 'NUTRIENT_MISSING'
  | 'PRICE_MISSING';

export interface CalcIssue {
  ingredientId: string;
  type: IssueType;
  /** true: die Zutat zählt in die Summen, das Ergebnis ist dadurch unvollständig */
  blocking: boolean;
  message: string;
  nutrient?: NutrientCode;
}

export type PriceQuality = 'current' | 'estimated' | 'historical';

/** Auf welcher Grundlage ein Preis ermittelt wurde (SDD 8: die Grundlage muss sichtbar sein). */
export interface PriceBasis {
  requested: CostStrategy;
  applied: CostStrategy;
  fellBack: boolean;
  observedOn: string | null;
  quality: PriceQuality;
  isOffer: boolean;
}

/** Ein berechneter Wert. value null: nichts bekannt. complete false: Mindestwert („≥“). */
export interface Measure {
  value: Dec | null;
  complete: boolean;
}

export type NutrientMeasures = Record<NutrientCode, Measure>;

export interface IngredientResult {
  id: string;
  name?: string;
  optional: boolean;
  /** zählt in Summen: nicht optional und mit Menge */
  counted: boolean;
  baseAmount: Dec | null;
  baseUnit: BaseUnit | null;
  costCents: Dec | null;
  unitPriceCentsPerK: Dec | null;
  priceBasis: PriceBasis | null;
  nutrients: Partial<Record<NutrientCode, Dec>>;
  issues: CalcIssue[];
}

export interface Breakdown {
  costCents: Measure;
  nutrients: NutrientMeasures;
}

export interface MemberResult extends Breakdown {
  memberId: string;
  factor: Dec;
}

export interface RecipeCalcResult {
  scale: Dec;
  servings: Dec;
  perIngredient: IngredientResult[];
  totals: Breakdown;
  perServing: Breakdown;
  perMember?: MemberResult[];
  derived: {
    /** g Eiweiß je 1 € Kosten pro Portion */
    proteinPerEuro: Dec | null;
    /** Cent je 100 g Eiweiß */
    costPer100gProteinCents: Dec | null;
  };
  completeness: {
    cost: boolean;
    /** alle acht Nährwerte */
    nutrition: boolean;
    /** nur kcal, Eiweiß, Kohlenhydrate, Fett */
    requiredNutrition: boolean;
  };
  dietFlags: DietFlag[];
  issues: CalcIssue[];
}
