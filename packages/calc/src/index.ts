// Reine Berechnungslogik ohne I/O: Einheiten, Kosten, Nährwerte, Skalierung.
export { Dec, dec, ZERO, type DecInput } from './decimal.js';
export {
  toBase,
  type ConversionFailure,
  type ConversionResult,
  type ConvertibleFood,
} from './units.js';
export { formatAmount, formatEuroFromCents, formatNumber, formatQuantity } from './format.js';
export { householdServings, scaleFactor } from './scaling.js';
export {
  HISTORICAL_AFTER_DAYS,
  PRICE_WINDOW_DAYS,
  consumptionCostCents,
  dayNumber,
  selectPrice,
  unitPriceCentsPerK,
  type PriceSelection,
} from './cost.js';
export { CALC_VERSION, calculateRecipe } from './recipe.js';
export type * from './types.js';
