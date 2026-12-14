import { describe, expect, it } from 'vitest';
import {
  HISTORICAL_AFTER_DAYS,
  consumptionCostCents,
  dayNumber,
  dec,
  householdServings,
  scaleFactor,
  selectPrice,
  unitPriceCentsPerK,
} from '../src/index.js';
import type { PriceObservation } from '../src/index.js';
import { ASOF, food, purchase } from './fixtures.js';

const obs = (
  centsPerK: string,
  observedOn: string,
  kind: PriceObservation['kind'] = 'purchase',
  isOffer = false,
): PriceObservation => ({ unitPriceCentsPerK: dec(centsPerK), observedOn, kind, isOffer });

const pick = (
  prices: PriceObservation[],
  strategy: Parameters<typeof selectPrice>[1],
  ref?: string,
) => selectPrice({ prices, referencePriceCentsPerK: ref ? dec(ref) : null }, strategy, ASOF);

describe('dayNumber', () => {
  it('rechnet Daten in fortlaufende Tage um', () => {
    expect(dayNumber('2026-12-14') - dayNumber('2026-12-13')).toBe(1);
    expect(dayNumber('2028-03-01') - dayNumber('2028-02-28')).toBe(2); // Schaltjahr
  });

  it('lehnt ungültige Daten ab', () => {
    expect(() => dayNumber('14.12.2026')).toThrow(RangeError);
    expect(() => dayNumber('2026-02-30')).toThrow(RangeError);
  });
});

describe('unitPriceCentsPerK', () => {
  it('rechnet Packungspreis auf Grundpreis um', () => {
    expect(unitPriceCentsPerK(129, 500).toString()).toBe('258'); // 2,58 €/kg
    expect(unitPriceCentsPerK(79, 250).toString()).toBe('316'); // 3,16 €/kg
  });

  it('Shrinkflation: gleicher Preis, kleinere Packung, höherer Grundpreis', () => {
    expect(unitPriceCentsPerK(129, 500).lt(unitPriceCentsPerK(129, 400))).toBe(true);
    expect(unitPriceCentsPerK(129, 400).toString()).toBe('322.5');
  });

  it('lehnt eine Packungsgröße ab 0 nicht ab, sondern wirft', () => {
    expect(() => unitPriceCentsPerK(100, 0)).toThrow(RangeError);
    expect(() => unitPriceCentsPerK(100, 'x')).toThrow();
  });
});

describe('consumptionCostCents', () => {
  it('berechnet nur die verbrauchte Menge, nicht die Packung', () => {
    expect(consumptionCostCents(dec(200), dec(179)).toString()).toBe('35.8');
  });
});

describe('selectPrice: last_purchase', () => {
  it('nimmt den jüngsten Einkauf und ignoriert manuelle Preise', () => {
    const r = pick(
      [obs('300', '2026-10-01'), obs('350', '2026-11-20'), obs('100', '2026-12-10', 'manual')],
      'last_purchase',
    );
    expect(r?.unitPriceCentsPerK.toString()).toBe('350');
    expect(r?.basis).toMatchObject({
      applied: 'last_purchase',
      fellBack: false,
      quality: 'current',
      observedOn: '2026-11-20',
    });
  });

  it('Kassenzettel zählt als Einkauf', () => {
    const r = pick([obs('400', '2026-12-01', 'receipt')], 'last_purchase');
    expect(r?.unitPriceCentsPerK.toString()).toBe('400');
  });

  it('bei gleichem Tag gewinnt der niedrigere Preis', () => {
    const r = pick(
      [obs('400', '2026-12-01'), obs('380', '2026-12-01'), obs('420', '2026-12-01')],
      'last_purchase',
    );
    expect(r?.unitPriceCentsPerK.toString()).toBe('380');
  });

  it('markiert Einkäufe älter als 180 Tage als historisch', () => {
    const old = new Date(Date.UTC(2026, 11, 14) - (HISTORICAL_AFTER_DAYS + 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(pick([obs('300', old)], 'last_purchase')?.basis.quality).toBe('historical');
    const edge = new Date(Date.UTC(2026, 11, 14) - HISTORICAL_AFTER_DAYS * 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(pick([obs('300', edge)], 'last_purchase')?.basis.quality).toBe('current');
  });

  it('ignoriert Preise nach dem Stichtag', () => {
    const r = pick([obs('300', '2026-12-01'), obs('999', '2026-12-20')], 'last_purchase');
    expect(r?.unitPriceCentsPerK.toString()).toBe('300');
  });

  it('fällt ohne Einkauf auf den Durchschnitt zurück und weist das aus', () => {
    const r = pick(
      [obs('200', '2026-12-01', 'manual'), obs('300', '2026-12-05', 'manual')],
      'last_purchase',
    );
    expect(r?.unitPriceCentsPerK.toString()).toBe('250');
    expect(r?.basis).toMatchObject({
      requested: 'last_purchase',
      applied: 'average',
      fellBack: true,
      observedOn: '2026-12-05',
    });
  });

  it('fällt zuletzt auf den Referenzpreis zurück (geschätzt)', () => {
    const r = pick([], 'last_purchase', '275');
    expect(r?.unitPriceCentsPerK.toString()).toBe('275');
    expect(r?.basis).toMatchObject({
      applied: 'reference',
      fellBack: true,
      quality: 'estimated',
      observedOn: null,
    });
  });

  it('liefert null, wenn gar kein Preis bekannt ist', () => {
    expect(pick([], 'last_purchase')).toBeNull();
  });
});

describe('selectPrice: cheapest', () => {
  it('nimmt den niedrigsten Preis der letzten 90 Tage, auch Angebote', () => {
    const r = pick(
      [obs('300', '2026-12-01'), obs('199', '2026-12-08', 'other', true), obs('150', '2026-01-01')],
      'cheapest',
    );
    expect(r?.unitPriceCentsPerK.toString()).toBe('199');
    expect(r?.basis).toMatchObject({ applied: 'cheapest', isOffer: true });
  });

  it('bei gleichem Preis gewinnt die jüngere Beobachtung', () => {
    const r = pick([obs('200', '2026-11-01'), obs('200', '2026-12-01')], 'cheapest');
    expect(r?.basis.observedOn).toBe('2026-12-01');
  });

  it('fällt ohne Preise im Fenster auf den Referenzpreis zurück', () => {
    const r = pick([obs('100', '2026-01-01')], 'cheapest', '320');
    expect(r?.basis).toMatchObject({ applied: 'reference', fellBack: true });
  });
});

describe('selectPrice: average', () => {
  it('mittelt die letzten 90 Tage ohne Angebote', () => {
    const r = pick(
      [
        obs('200', '2026-12-01'),
        obs('300', '2026-11-01'),
        obs('50', '2026-12-05', 'other', true),
        obs('900', '2026-01-01'),
      ],
      'average',
    );
    expect(r?.unitPriceCentsPerK.toString()).toBe('250');
    expect(r?.basis.observedOn).toBe('2026-12-01');
  });

  it('nur Angebote im Fenster ergeben keinen Durchschnitt', () => {
    expect(pick([obs('50', '2026-12-05', 'other', true)], 'average')).toBeNull();
  });
});

describe('selectPrice: reference', () => {
  it('nutzt nur den Referenzpreis', () => {
    const r = pick([obs('100', '2026-12-01')], 'reference', '400');
    expect(r?.unitPriceCentsPerK.toString()).toBe('400');
    expect(r?.basis).toMatchObject({ applied: 'reference', fellBack: false, quality: 'estimated' });
  });

  it('ohne Referenzpreis kein Ergebnis', () => {
    expect(pick([obs('100', '2026-12-01')], 'reference')).toBeNull();
  });
});

describe('Skalierung', () => {
  it('scaleFactor teilt Ziel- durch Standardportionen', () => {
    expect(scaleFactor(4, 5).toString()).toBe('1.25');
    expect(scaleFactor(4, '3.9').toString()).toBe('0.975');
  });

  it('wirft bei Portionen ≤ 0 oder ungültigen Zahlen', () => {
    expect(() => scaleFactor(0, 4)).toThrow(RangeError);
    expect(() => scaleFactor(4, 0)).toThrow(RangeError);
    expect(() => scaleFactor(4, -1)).toThrow(RangeError);
    expect(() => scaleFactor(Number.NaN, 4)).toThrow(RangeError);
  });

  it('householdServings summiert Portionsfaktoren', () => {
    expect(
      householdServings([
        { portionFactor: 1 },
        { portionFactor: 1 },
        { portionFactor: '0.8' },
        { portionFactor: '0.6' },
        { portionFactor: '0.5' },
      ]).toString(),
    ).toBe('3.9');
    expect(householdServings([]).toString()).toBe('0');
  });
});

describe('food-Fixture', () => {
  it('ist ein eigenes Objekt je Aufruf', () => {
    expect(food({ id: 'a', prices: [purchase('100')] }).prices).toHaveLength(1);
  });
});
