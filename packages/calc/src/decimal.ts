import Decimal from 'decimal.js';

/**
 * Eigene Decimal-Klasse mit festen Einstellungen, damit Ergebnisse reproduzierbar sind
 * und nicht von globalen Einstellungen abhängen. Gerundet wird nur bei der Anzeige.
 */
export const Dec = Decimal.clone({ precision: 28, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof Dec>;

export type DecInput = Dec | string | number;

export function dec(value: DecInput): Dec {
  return new Dec(value);
}

export const ZERO: Dec = dec(0);
