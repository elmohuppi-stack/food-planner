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
