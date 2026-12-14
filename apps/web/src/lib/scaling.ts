import { dec, formatAmount, householdServings, scaleFactor } from '@myfood/calc';
import { UNITS, type UnitCode } from '@myfood/shared';

/** Faktor target/servings; bei ungültigen Werten 1 (kein Skalieren). */
export function factorFor(servings: number, target: number): number {
  try {
    return scaleFactor(servings, target).toNumber();
  } catch {
    return 1;
  }
}

/**
 * Skalierte Mengenangabe für die Zutatenliste: „500 g“, „1,5 EL“, „3 Stück“.
 * Ohne Menge („nach Geschmack“) kommt null zurück. Sehr kleine Mengen behalten mehr Nachkommastellen.
 */
export function scaledAmount(
  amount: number | null,
  unit: UnitCode | null,
  factor: number,
): string | null {
  if (amount === null) return null;
  const value = dec(amount).times(factor);
  if (!value.isFinite()) return null;
  const places = value.abs().lt(1) ? 2 : 1;
  if (!unit) return formatAmountNoUnit(value.toNumber(), places);
  return formatAmount(value, unit, places);
}

function formatAmountNoUnit(value: number, places: number): string {
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: places }).format(value);
}

/** Portionen für „Für den Haushalt“: Summe der Faktoren aktiver Mitglieder, auf 0,1 gerundet. */
export function householdTarget(members: { portionFactor: number; active: boolean }[]): number {
  const total = householdServings(members.filter((m) => m.active)).toNumber();
  return Math.round(total * 10) / 10;
}

export const unitName = (unit: UnitCode | null) => (unit ? UNITS[unit].label : '');
