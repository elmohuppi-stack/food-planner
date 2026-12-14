import { describe, expect, it } from 'vitest';
import type { UnitCode } from '@myfood/shared';
import { dec, toBase, type ConvertibleFood } from '../src/index.js';

const food = (over: Partial<ConvertibleFood> = {}): ConvertibleFood => ({
  baseUnit: 'g',
  densityGPerMl: null,
  conversions: {},
  ...over,
});

const grams = (amount: string, unit: UnitCode, f: ConvertibleFood) => {
  const r = toBase(amount, unit, f);
  if (!r.ok) throw new Error(`unerwartet: ${r.message}`);
  return r.amount.toString();
};

describe('toBase: feste Einheiten', () => {
  it('Masse in g-Lebensmitteln', () => {
    expect(grams('200', 'g', food())).toBe('200');
    expect(grams('1.5', 'kg', food())).toBe('1500');
    expect(grams('250', 'mg', food())).toBe('0.25');
  });

  it('Volumen in ml-Lebensmitteln', () => {
    expect(grams('20', 'ml', food({ baseUnit: 'ml' }))).toBe('20');
    expect(grams('0.5', 'l', food({ baseUnit: 'ml' }))).toBe('500');
    expect(grams('2', 'cl', food({ baseUnit: 'ml' }))).toBe('20');
  });

  it('Haushaltsmaße haben feste Richtwerte', () => {
    expect(grams('2', 'el', food({ baseUnit: 'ml' }))).toBe('30');
    expect(grams('1', 'tl', food({ baseUnit: 'ml' }))).toBe('5');
    expect(grams('1', 'prise', food())).toBe('0.5');
  });
});

describe('toBase: Dichte', () => {
  const oil = food({ densityGPerMl: dec('0.91') });

  it('2 EL Olivenöl ergeben 27,3 g', () => {
    expect(grams('2', 'el', oil)).toBe('27.3');
  });

  it('Masse in ml-Lebensmitteln: 91 g Öl sind 100 ml', () => {
    expect(grams('91', 'g', { ...oil, baseUnit: 'ml' })).toBe('100');
  });

  it('ohne Dichte ist der Wechsel Volumen ↔ Masse nicht möglich', () => {
    const r = toBase('2', 'el', food());
    expect(r).toMatchObject({ ok: false, code: 'UNCONVERTIBLE', reason: 'NO_DENSITY', unit: 'el' });
    const r2 = toBase('100', 'g', food({ baseUnit: 'ml' }));
    expect(r2).toMatchObject({ ok: false, reason: 'NO_DENSITY' });
  });

  it('eine Dichte von 0 oder weniger gilt als fehlend', () => {
    expect(toBase('1', 'el', food({ densityGPerMl: dec(0) }))).toMatchObject({
      reason: 'NO_DENSITY',
    });
  });
});

describe('toBase: lebensmittelspezifische Umrechnung', () => {
  it('Stück über Stückgewicht', () => {
    const onion = food({ conversions: { stueck: dec(80) } });
    expect(grams('2', 'stueck', onion)).toBe('160');
  });

  it('Bund Petersilie ohne Umrechnung liefert einen Fehler, keine 0', () => {
    const r = toBase('1', 'bund', food());
    expect(r).toMatchObject({
      ok: false,
      code: 'UNCONVERTIBLE',
      reason: 'NO_FOOD_CONVERSION',
      unit: 'bund',
    });
  });

  it('Stück ohne Stückgewicht liefert einen Fehler', () => {
    expect(toBase('1', 'stueck', food())).toMatchObject({
      ok: false,
      reason: 'NO_FOOD_CONVERSION',
    });
  });

  it('eine eigene Umrechnung hat Vorrang vor dem festen Faktor', () => {
    // Beispiel: 1 EL Honig = 21 g statt 15 ml-Dichte-Rechnung
    const honey = food({ conversions: { el: dec(21) } });
    expect(grams('2', 'el', honey)).toBe('42');
  });

  it('Umrechnung gilt in der Bezugsgröße des Lebensmittels (ml)', () => {
    const milk = food({ baseUnit: 'ml', conversions: { glas: dec(200) } });
    const r = toBase('2', 'glas', milk);
    expect(r).toMatchObject({ ok: true, baseUnit: 'ml' });
    if (r.ok) expect(r.amount.toString()).toBe('400');
  });
});

describe('toBase: ungültige Mengen', () => {
  it('lehnt negative und nicht endliche Mengen ab', () => {
    expect(toBase('-1', 'g', food())).toMatchObject({ ok: false, code: 'INVALID_AMOUNT' });
    expect(toBase(Number.NaN, 'g', food())).toMatchObject({ ok: false, code: 'INVALID_AMOUNT' });
    expect(toBase(Number.POSITIVE_INFINITY, 'g', food())).toMatchObject({ ok: false });
  });

  it('0 ist erlaubt', () => {
    expect(grams('0', 'g', food())).toBe('0');
  });
});
