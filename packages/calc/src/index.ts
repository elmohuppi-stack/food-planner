// Reine Berechnungslogik ohne I/O. Kosten und Nährwerte folgen in T3.
export { Dec, dec, ZERO, type DecInput } from './decimal.js';
export {
  toBase,
  type ConversionFailure,
  type ConversionResult,
  type ConvertibleFood,
} from './units.js';
export { formatAmount, formatEuroFromCents, formatNumber, formatQuantity } from './format.js';
