import { dec, type Dec, type DecInput } from './decimal.js';

/** Faktor, mit dem alle Mengen eines Rezepts multipliziert werden. */
export function scaleFactor(servings: DecInput, targetServings: DecInput): Dec {
  const from = dec(servings);
  const to = dec(targetServings);
  if (!from.isFinite() || !from.gt(0)) throw new RangeError('servings muss größer als 0 sein.');
  if (!to.isFinite() || !to.gt(0)) throw new RangeError('targetServings muss größer als 0 sein.');
  return to.div(from);
}

/** Summe der Portionsfaktoren, z. B. 1 + 1 + 0,8 + 0,6 + 0,5 = 3,9 Standardportionen. */
export function householdServings(members: readonly { portionFactor: DecInput }[]): Dec {
  return members.reduce((sum, m) => sum.plus(m.portionFactor), dec(0));
}
