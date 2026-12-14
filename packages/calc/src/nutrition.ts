import type { NutrientCode } from '@myfood/shared';
import { NUTRIENT_CODES } from '@myfood/shared';
import { dec, type Dec, type DecInput } from './decimal.js';
import type { Measure, NutrientMeasures } from './types.js';

/** Nährstoffmenge einer Zutat aus Werten pro 100 g bzw. 100 ml. */
export function nutrientAmount(baseAmount: Dec, per100: Dec): Dec {
  return baseAmount.div(100).times(per100);
}

/**
 * Summiert bekannte Beiträge. Ohne jeden bekannten Beitrag und bei Lücken bleibt der Wert
 * null statt 0; bei Lücken mit Teilsumme ist es ein Mindestwert (complete = false).
 */
export function sumMeasure(contributions: readonly Dec[], complete: boolean): Measure {
  if (contributions.length === 0) return { value: complete ? dec(0) : null, complete };
  return { value: contributions.reduce((s, c) => s.plus(c), dec(0)), complete };
}

export function divideMeasure(m: Measure, by: DecInput): Measure {
  return { value: m.value ? m.value.div(by) : null, complete: m.complete };
}

export function timesMeasure(m: Measure, by: DecInput): Measure {
  return { value: m.value ? m.value.times(by) : null, complete: m.complete };
}

export function mapNutrients(
  nutrients: NutrientMeasures,
  fn: (m: Measure) => Measure,
): NutrientMeasures {
  const out = {} as NutrientMeasures;
  for (const code of NUTRIENT_CODES) out[code] = fn(nutrients[code]);
  return out;
}

export function emptyContributions(): Record<NutrientCode, Dec[]> {
  const out = {} as Record<NutrientCode, Dec[]>;
  for (const code of NUTRIENT_CODES) out[code] = [];
  return out;
}
