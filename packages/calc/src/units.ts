import { UNITS, type BaseUnit, type UnitCode } from '@myfood/shared';
import { dec, type Dec, type DecInput } from './decimal.js';

/** Was die Umrechnung über ein Lebensmittel wissen muss. */
export interface ConvertibleFood {
  /** Bezugsgröße für Nährwerte und Preise des Lebensmittels */
  baseUnit: BaseUnit;
  /** Dichte in g/ml, nötig für Masse ↔ Volumen */
  densityGPerMl: Dec | null;
  /** Menge in baseUnit (g oder ml), die eine Einheit ergibt, z. B. stueck → 80 (Zwiebel, g) */
  conversions: Partial<Record<UnitCode, Dec>>;
}

export type ConversionFailure =
  | {
      ok: false;
      code: 'UNCONVERTIBLE';
      reason: 'NO_FOOD_CONVERSION';
      unit: UnitCode;
      message: string;
    }
  | { ok: false; code: 'UNCONVERTIBLE'; reason: 'NO_DENSITY'; unit: UnitCode; message: string }
  | { ok: false; code: 'INVALID_AMOUNT'; unit: UnitCode; message: string };

export type ConversionResult = { ok: true; amount: Dec; baseUnit: BaseUnit } | ConversionFailure;

const fail = (
  reason: 'NO_FOOD_CONVERSION' | 'NO_DENSITY',
  unit: UnitCode,
  message: string,
): ConversionFailure => ({ ok: false, code: 'UNCONVERTIBLE', reason, unit, message });

/**
 * Rechnet eine Menge in die Bezugsgröße des Lebensmittels um (g oder ml).
 *
 * Reihenfolge (Plan Kap. 4.4):
 *  1. Eine lebensmittelspezifische Umrechnung für genau diese Einheit hat Vorrang.
 *  2. Masse- und Volumeneinheiten über ihren festen Faktor; der Wechsel zwischen
 *     Masse und Volumen braucht die Dichte.
 *  3. Alles andere (Stück, Bund, Dose, …) braucht eine Umrechnung am Lebensmittel.
 *
 * Nicht umrechenbare Mengen liefern einen Fehler. Es wird nie stillschweigend 0 oder
 * die Rohmenge zurückgegeben.
 */
export function toBase(amount: DecInput, unit: UnitCode, food: ConvertibleFood): ConversionResult {
  const value = dec(amount);
  if (!value.isFinite() || value.isNegative()) {
    return {
      ok: false,
      code: 'INVALID_AMOUNT',
      unit,
      message: 'Die Menge muss eine Zahl ab 0 sein.',
    };
  }

  const own = food.conversions[unit];
  if (own) return { ok: true, amount: value.times(own), baseUnit: food.baseUnit };

  const def = UNITS[unit];
  if (def.dimension === null || def.factor === null || def.dimension === 'count') {
    return fail(
      'NO_FOOD_CONVERSION',
      unit,
      `Für „${def.label}“ ist beim Lebensmittel keine Umrechnung in ${food.baseUnit} hinterlegt.`,
    );
  }

  const scaled = value.times(def.factor);
  const isMass = def.dimension === 'mass';

  if ((isMass && food.baseUnit === 'g') || (!isMass && food.baseUnit === 'ml')) {
    return { ok: true, amount: scaled, baseUnit: food.baseUnit };
  }

  const density = food.densityGPerMl;
  if (!density || density.lte(0)) {
    return fail(
      'NO_DENSITY',
      unit,
      `Für die Umrechnung von ${def.label} in ${food.baseUnit} fehlt die Dichte des Lebensmittels.`,
    );
  }
  // Masse → ml: g / (g/ml). Volumen → g: ml × (g/ml).
  return {
    ok: true,
    amount: isMass ? scaled.div(density) : scaled.times(density),
    baseUnit: food.baseUnit,
  };
}
