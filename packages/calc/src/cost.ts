import type { CostStrategy } from '@myfood/shared';
import { dec, type Dec, type DecInput } from './decimal.js';
import type { CalcFood, PriceBasis, PriceObservation } from './types.js';

/** Fenster für Durchschnitt und günstigsten Preis. */
export const PRICE_WINDOW_DAYS = 90;
/** Ältere Einkaufspreise gelten als „historisch“. */
export const HISTORICAL_AFTER_DAYS = 180;

const MS_PER_DAY = 86_400_000;

/** Tage seit 1970 für ein ISO-Datum JJJJ-MM-TT; ungültige Daten werfen. */
export function dayNumber(date: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new RangeError(`Ungültiges Datum: ${date}`);
  const [, y, m, d] = match;
  const t = Date.UTC(Number(y), Number(m) - 1, Number(d));
  if (new Date(t).getUTCMonth() !== Number(m) - 1)
    throw new RangeError(`Ungültiges Datum: ${date}`);
  return Math.floor(t / MS_PER_DAY);
}

/** Grundpreis in Cent pro kg bzw. l aus Packungspreis (Cent) und Packungsgröße (g bzw. ml). */
export function unitPriceCentsPerK(priceCents: DecInput, packageSize: DecInput): Dec {
  const size = dec(packageSize);
  if (!size.isFinite() || !size.gt(0))
    throw new RangeError('Packungsgröße muss größer als 0 sein.');
  return dec(priceCents).times(1000).div(size);
}

export interface PriceSelection {
  unitPriceCentsPerK: Dec;
  basis: PriceBasis;
}

interface Dated {
  p: PriceObservation;
  day: number;
}

const CHAINS: Record<CostStrategy, readonly CostStrategy[]> = {
  last_purchase: ['last_purchase', 'average', 'reference'],
  cheapest: ['cheapest', 'reference'],
  average: ['average', 'reference'],
  reference: ['reference'],
};

/**
 * Wählt den Preis je Lebensmittel nach Strategie. Fehlt die gewünschte Grundlage, wird
 * bis zum Referenzpreis zurückgefallen; `basis` sagt, was tatsächlich verwendet wurde.
 * Preise nach dem Stichtag werden ignoriert. Kein Preis → null (nie stillschweigend 0).
 */
export function selectPrice(
  food: Pick<CalcFood, 'prices' | 'referencePriceCentsPerK'>,
  requested: CostStrategy,
  asOf: string,
): PriceSelection | null {
  const today = dayNumber(asOf);
  const known: Dated[] = food.prices
    .map((p) => ({ p, day: dayNumber(p.observedOn) }))
    .filter((x) => x.day <= today);
  const window = known.filter((x) => today - x.day <= PRICE_WINDOW_DAYS);

  const make = (
    applied: CostStrategy,
    price: Dec,
    observedOn: string | null,
    quality: PriceBasis['quality'],
    isOffer: boolean,
  ): PriceSelection => ({
    unitPriceCentsPerK: price,
    basis: { requested, applied, fellBack: applied !== requested, observedOn, quality, isOffer },
  });

  const candidates: Record<CostStrategy, () => PriceSelection | null> = {
    last_purchase: () => {
      const purchases = known.filter((x) => x.p.kind === 'purchase' || x.p.kind === 'receipt');
      const best = purchases.reduce<Dated | null>((acc, x) => {
        if (!acc || x.day > acc.day) return x;
        if (x.day === acc.day && x.p.unitPriceCentsPerK.lt(acc.p.unitPriceCentsPerK)) return x;
        return acc;
      }, null);
      if (!best) return null;
      const quality = today - best.day > HISTORICAL_AFTER_DAYS ? 'historical' : 'current';
      return make(
        'last_purchase',
        best.p.unitPriceCentsPerK,
        best.p.observedOn,
        quality,
        best.p.isOffer,
      );
    },
    cheapest: () => {
      const best = window.reduce<Dated | null>((acc, x) => {
        if (!acc || x.p.unitPriceCentsPerK.lt(acc.p.unitPriceCentsPerK)) return x;
        if (x.p.unitPriceCentsPerK.eq(acc.p.unitPriceCentsPerK) && x.day > acc.day) return x;
        return acc;
      }, null);
      if (!best) return null;
      return make(
        'cheapest',
        best.p.unitPriceCentsPerK,
        best.p.observedOn,
        'current',
        best.p.isOffer,
      );
    },
    average: () => {
      const regular = window.filter((x) => !x.p.isOffer);
      if (regular.length === 0) return null;
      const sum = regular.reduce((s, x) => s.plus(x.p.unitPriceCentsPerK), dec(0));
      const latest = regular.reduce((a, x) => (x.day > a.day ? x : a));
      return make('average', sum.div(regular.length), latest.p.observedOn, 'current', false);
    },
    reference: () =>
      food.referencePriceCentsPerK
        ? make('reference', food.referencePriceCentsPerK, null, 'estimated', false)
        : null,
  };

  for (const step of CHAINS[requested]) {
    const hit = candidates[step]();
    if (hit) return hit;
  }
  return null;
}

/** Verbrauchskosten in Cent: Menge in g/ml mal Grundpreis pro 1000 g bzw. ml. */
export function consumptionCostCents(baseAmount: Dec, unitPriceCentsPerK: Dec): Dec {
  return baseAmount.times(unitPriceCentsPerK).div(1000);
}
