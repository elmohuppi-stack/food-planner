import { UNITS, type UnitCode } from '@myfood/shared';
import { Dec, dec, type DecInput } from './decimal.js';

const LOCALE = 'de-DE';

/** Rundet kaufmännisch (half-up) auf `places` Nachkommastellen und formatiert deutsch. */
export function formatNumber(value: DecInput, places = 2): string {
  const rounded = dec(value).toDecimalPlaces(places, Dec.ROUND_HALF_UP);
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  }).format(rounded.toNumber());
}

/** Wie formatNumber, lässt aber unnötige Nachkommastellen weg (200 statt 200,0). */
export function formatQuantity(value: DecInput, maxPlaces = 1): string {
  const rounded = dec(value).toDecimalPlaces(maxPlaces, Dec.ROUND_HALF_UP);
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxPlaces,
  }).format(rounded.toNumber());
}

/** Formatiert einen Betrag, der in Cent vorliegt, als „1,29 €“. Rundung erst hier. */
export function formatEuroFromCents(cents: DecInput): string {
  const euros = dec(cents).div(100).toDecimalPlaces(2, Dec.ROUND_HALF_UP);
  return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'EUR' }).format(
    euros.toNumber(),
  );
}

/** „200 g“, „1,5 EL“. */
export function formatAmount(value: DecInput, unit: UnitCode, maxPlaces = 1): string {
  return `${formatQuantity(value, maxPlaces)} ${UNITS[unit].label}`;
}
