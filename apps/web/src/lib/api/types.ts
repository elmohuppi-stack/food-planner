/** Antworttypen der API, soweit das Frontend sie braucht. Eingaben validiert `packages/shared`. */
import type {
  CostStrategy,
  DietFlag,
  FoodListItem,
  FoodListResponse,
  MeResponse,
  NutrientCode,
  UnitCode,
} from '@myfood/shared';

export type {
  CostStrategy,
  DietFlag,
  FoodListItem,
  FoodListResponse,
  MeResponse,
  NutrientCode,
  UnitCode,
};

export interface NamedRef {
  id: string;
  name: string;
}

export interface NutrientDef {
  code: NutrientCode;
  name: string;
  unit: 'kcal' | 'g';
  required: boolean;
}

export interface ReferenceData {
  foodCategories: NamedRef[];
  recipeCategories: NamedRef[];
  nutrients: NutrientDef[];
}

export interface Store {
  id: string;
  name: string;
  chain: string | null;
}

export interface FoodNutrient {
  code: NutrientCode;
  per100: number;
  source: string;
  retrievedAt: string;
  effective: boolean;
}

export interface FoodDetail {
  id: string;
  name: string;
  category: NamedRef | null;
  baseUnit: 'g' | 'ml';
  densityGPerMl: number | null;
  dietFlags: DietFlag[];
  seasonMonths: number[] | null;
  referencePriceCentsPerK: string | null;
  isBasic: boolean;
  isGlobal: boolean;
  notes: string | null;
  aliases: { id: string; alias: string }[];
  conversions: { unit: UnitCode; baseAmount: number }[];
  nutrients: FoodNutrient[];
  missingRequiredNutrients: NutrientCode[];
}

export interface FoodUsage {
  recipes: {
    id: string;
    name: string;
    archived: boolean;
    amount: number | null;
    unit: string | null;
  }[];
}

export interface Product {
  id: string;
  foodId: string;
  foodName: string;
  name: string;
  brand: string | null;
  packageSize: number;
  ean: string | null;
  source: 'manual' | 'off';
  retrievedAt: string | null;
  latestPrice: {
    priceCents: number;
    observedOn: string;
    unitPriceCentsPerK: string;
    storeName: string | null;
  } | null;
}

export interface Price {
  id: string;
  priceCents: number;
  packageSize: number;
  unitPriceCentsPerK: string;
  observedOn: string;
  kind: string;
  isOffer: boolean;
  storeId: string | null;
  storeName: string | null;
}

export interface ExternalProduct {
  ean: string;
  name: string;
  brand: string | null;
  packageSize: number | null;
  packageUnit: 'g' | 'ml' | null;
  nutrients: Partial<Record<NutrientCode, number>>;
  source: 'off';
  retrievedAt: string;
}

export const DIET_LABELS: Record<DietFlag, string> = {
  vegetarian: 'vegetarisch',
  vegan: 'vegan',
  gluten_free: 'glutenfrei',
  lactose_free: 'laktosefrei',
};

export const SOURCE_LABELS: Record<string, string> = {
  manual: 'manuell',
  label: 'Verpackung',
  off: 'Open Food Facts',
  bls_4_0: 'BLS 4.0',
};

export const PRICE_KIND_LABELS: Record<string, string> = {
  purchase: 'Einkauf',
  receipt: 'Kassenbon',
  manual: 'manuell',
  open_prices: 'Open Prices',
  other: 'sonstige',
};

export const STRATEGY_LABELS: Record<CostStrategy, string> = {
  last_purchase: 'Letzter Einkaufspreis',
  cheapest: 'Günstigster Preis',
  average: 'Durchschnittspreis',
  reference: 'Referenzpreis',
};

// ---------------------------------------------------------------- Rezepte

export interface ImageLinks {
  url: string;
  thumbUrl: string;
}

/** Kennzahlen pro Standardportion; Cent als Dezimalstring, Nährwerte als Zahl. */
export interface RecipeMetrics {
  costStrategy: CostStrategy;
  asOf: string;
  computedAt: string;
  totalCostCents: string | null;
  costPerServingCents: string | null;
  costComplete: boolean;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  satFat: number | null;
  sugar: number | null;
  salt: number | null;
  nutritionComplete: boolean;
  requiredNutritionComplete: boolean;
  proteinPerEuro: number | null;
  costPer100gProteinCents: string | null;
  dietFlags: DietFlag[];
  issueCount: number;
}

export interface RecipeListItem {
  id: string;
  name: string;
  image: ImageLinks | null;
  servings: number;
  prepMinutes: number | null;
  totalMinutes: number | null;
  difficulty: number | null;
  rating: number | null;
  isFavorite: boolean;
  lastCookedOn: string | null;
  archived: boolean;
  categories: NamedRef[];
  metrics: RecipeMetrics | null;
}

export interface RecipeListResponse {
  items: RecipeListItem[];
  total: number;
  page: number;
  pageSize: number;
  strategy: CostStrategy;
}

export interface RecipeIngredient {
  id: string;
  position: number;
  groupLabel: string | null;
  rawText: string;
  foodId: string | null;
  foodName: string | null;
  amount: number | null;
  unit: UnitCode | null;
  preparation: string | null;
  optional: boolean;
}

export interface Measure {
  value: string | null;
  complete: boolean;
}

export interface CalcIssue {
  ingredientId: string;
  type: string;
  blocking: boolean;
  message: string;
  nutrient?: NutrientCode;
}

export interface PriceBasis {
  requested: CostStrategy;
  applied: CostStrategy;
  fellBack: boolean;
  observedOn: string | null;
  quality: 'current' | 'estimated' | 'historical';
  isOffer: boolean;
}

export interface Breakdown {
  costCents: Measure;
  nutrients: Record<NutrientCode, Measure>;
}

export interface CalcIngredientResult {
  id: string;
  name: string | null;
  optional: boolean;
  counted: boolean;
  baseAmount: string | null;
  baseUnit: 'g' | 'ml' | null;
  costCents: string | null;
  unitPriceCentsPerK: string | null;
  priceBasis: PriceBasis | null;
  nutrients: Record<string, string>;
  issues: CalcIssue[];
}

export interface CalcResult {
  scale: string;
  servings: string;
  totals: Breakdown;
  perServing: Breakdown;
  perMember?: ({ memberId: string; factor: string } & Breakdown)[];
  derived: { proteinPerEuro: string | null; costPer100gProteinCents: string | null };
  completeness: { cost: boolean; nutrition: boolean; requiredNutrition: boolean };
  dietFlags: DietFlag[];
  issues: CalcIssue[];
  ingredients: CalcIngredientResult[];
}

export interface CalcResponse extends CalcResult {
  recipeId?: string;
  strategy: CostStrategy;
  asOf: string;
  memberNames?: Record<string, string>;
}

export interface RecipeDetail {
  id: string;
  name: string;
  description: string | null;
  image: ImageLinks | null;
  servings: number;
  prepMinutes: number | null;
  totalMinutes: number | null;
  difficulty: number | null;
  rating: number | null;
  isFavorite: boolean;
  notes: string | null;
  sourceUrl: string | null;
  lastCookedOn: string | null;
  cookedCount: number;
  archived: boolean;
  categories: NamedRef[];
  tags: string[];
  ingredients: RecipeIngredient[];
  steps: { position: number; text: string }[];
  metrics: RecipeMetrics | null;
  calculation: CalcResult | null;
}

export interface Candidate {
  foodId: string;
  name: string;
  baseUnit: 'g' | 'ml';
  score: number;
  matchedAlias: string | null;
}

export interface ParsedLine {
  index: number;
  kind: 'ingredient' | 'heading' | 'empty';
  raw: string;
  amount: number | null;
  amountRange: [number, number] | null;
  unit: UnitCode | null;
  unitInferred: boolean;
  name: string;
  preparation: string | null;
  optional: boolean;
  approximate: boolean;
  parts: string[];
  warnings: string[];
  candidates: Candidate[];
  selectedFoodId: string | null;
}

// ---------------------------------------------------------------- Dashboard

export interface DashboardRecipe {
  id: string;
  name: string;
  costPerServingCents: string | null;
  kcal: number | null;
  protein: number | null;
  proteinPerEuro: number | null;
  lastCookedOn: string | null;
}

export interface DashboardData {
  strategy: CostStrategy;
  recipeCount: number;
  completeCount: number;
  averageCostPerServingCents: number | null;
  averageProteinPerServing: number | null;
  cheapest: DashboardRecipe[];
  highestProtein: DashboardRecipe[];
  incomplete: { id: string; name: string; reasons: { code: string; count: number }[] }[];
  incompleteCount: number;
  recentlyCooked: { id: string; name: string; lastCookedOn: string | null }[];
}

export const REASON_LABELS: Record<string, string> = {
  PRICE_MISSING: 'Preis fehlt',
  NUTRIENT_MISSING: 'Nährwerte fehlen',
  UNASSIGNED_FOOD: 'Zutat nicht zugeordnet',
  UNCONVERTIBLE: 'Einheit nicht umrechenbar',
  INVALID_AMOUNT: 'Menge ungültig',
};

export interface Household {
  id: string;
  name: string;
  defaultCostStrategy: CostStrategy;
}
