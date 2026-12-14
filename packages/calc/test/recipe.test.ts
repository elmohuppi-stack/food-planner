import { describe, expect, it } from 'vitest';
import { CALC_VERSION, calculateRecipe, dec, formatEuroFromCents } from '../src/index.js';
import {
  ASOF,
  flags,
  food,
  fullNutrients,
  ing,
  nutrients,
  purchase,
  recipe,
  sddExample,
} from './fixtures.js';

const nbsp = (s: string) => s.replace(new RegExp(String.fromCharCode(160), 'g'), ' ');
const val = (m: { value: { toString(): string } | null }) => m.value?.toString() ?? null;

describe('calculateRecipe: SDD-Beispiel (Kap. 8)', () => {
  const r = calculateRecipe(recipe(sddExample()));

  it('ergibt 515,4 Cent, angezeigt als 5,15 €', () => {
    expect(val(r.totals.costCents)).toBe('515.4');
    expect(r.completeness.cost).toBe(true);
    expect(nbsp(formatEuroFromCents(r.totals.costCents.value!))).toBe('5,15 €');
  });

  it('Kosten pro Portion: 128,85 Cent', () => {
    expect(val(r.perServing.costCents)).toBe('128.85');
  });

  it('Zeilenkosten stimmen und nennen ihre Preisgrundlage', () => {
    expect(r.perIngredient.map((i) => i.costCents?.toString())).toEqual([
      '35.8',
      '359.6',
      '60',
      '50',
      '10',
    ]);
    expect(r.perIngredient[0]?.priceBasis).toMatchObject({
      applied: 'last_purchase',
      fellBack: false,
      observedOn: '2026-12-02',
    });
  });

  it('Öl wird in ml gerechnet (Bezugsgröße des Lebensmittels)', () => {
    expect(r.perIngredient[4]).toMatchObject({ baseUnit: 'ml' });
    expect(r.perIngredient[4]?.baseAmount?.toString()).toBe('20');
  });
});

describe('calculateRecipe: Skalierung', () => {
  const base = calculateRecipe(recipe(sddExample()));
  const five = calculateRecipe(recipe(sddExample(), { targetServings: dec(5) }));

  it('Pro-Portion-Werte bleiben, Gesamtwerte wachsen mit 1,25', () => {
    expect(val(five.perServing.costCents)).toBe(val(base.perServing.costCents));
    expect(val(five.perServing.nutrients.protein)).toBe(val(base.perServing.nutrients.protein));
    expect(val(five.totals.costCents)).toBe('644.25');
    expect(five.scale.toString()).toBe('1.25');
    expect(five.perIngredient[1]?.baseAmount?.toString()).toBe('500');
  });

  it('Haushaltsportionen 3,9 ergeben 97,5 % der Standardmenge', () => {
    const house = calculateRecipe(recipe(sddExample(), { targetServings: dec('3.9') }));
    expect(house.perIngredient[0]?.baseAmount?.toString()).toBe('195');
    expect(val(house.perServing.costCents)).toBe('128.85');
  });

  it('wirft bei ungültigen Portionen', () => {
    expect(() => calculateRecipe(recipe(sddExample(), { servings: dec(0) }))).toThrow(RangeError);
    expect(() => calculateRecipe(recipe(sddExample(), { targetServings: dec(-1) }))).toThrow(
      RangeError,
    );
  });
});

describe('calculateRecipe: Nährwerte', () => {
  it('summiert pro 100 g auf die Menge und teilt durch die Portionen', () => {
    const f = food({ id: 'a', nutrients: fullNutrients({ energy_kcal: '350', protein: '12' }) });
    const r = calculateRecipe(
      recipe([ing('a', '200', 'g', f)], { servings: dec(2), targetServings: dec(2) }),
    );
    expect(val(r.totals.nutrients.energy_kcal)).toBe('700');
    expect(val(r.perServing.nutrients.energy_kcal)).toBe('350');
    expect(val(r.perServing.nutrients.protein)).toBe('12');
    expect(r.completeness).toEqual({ cost: false, nutrition: true, requiredNutrition: true });
  });

  it('fehlender Ballaststoffwert: unvollständig, Pflichtwerte trotzdem vollständig', () => {
    const noFiber = food({
      id: 'b',
      prices: [purchase('100')],
      nutrients: (() => {
        const n = fullNutrients();
        delete n.fiber;
        return n;
      })(),
    });
    const ok = food({ id: 'c', prices: [purchase('100')], nutrients: fullNutrients() });
    const r = calculateRecipe(recipe([ing('b', '100', 'g', noFiber), ing('c', '100', 'g', ok)]));
    expect(r.completeness).toEqual({ cost: true, nutrition: false, requiredNutrition: true });
    expect(r.totals.nutrients.fiber).toMatchObject({ complete: false });
    expect(val(r.totals.nutrients.fiber)).toBe('3'); // nur der bekannte Anteil: Mindestwert
    expect(val(r.totals.nutrients.protein)).toBe('20');
    expect(r.issues).toEqual([
      expect.objectContaining({
        type: 'NUTRIENT_MISSING',
        nutrient: 'fiber',
        ingredientId: 'b',
        blocking: true,
      }),
    ]);
  });

  it('ein Nährwert, den keine Zutat kennt, bleibt null statt 0', () => {
    const f = food({ id: 'd', nutrients: nutrients({ energy_kcal: '100' }) });
    const r = calculateRecipe(recipe([ing('d', '100', 'g', f)]));
    expect(r.totals.nutrients.salt).toEqual({ value: null, complete: false });
    expect(r.perServing.nutrients.salt).toEqual({ value: null, complete: false });
    expect(val(r.totals.nutrients.energy_kcal)).toBe('100');
  });

  it('ein ausdrücklich erfasster Wert 0 ist bekannt', () => {
    const f = food({ id: 'e', nutrients: fullNutrients({ sugar: '0' }) });
    const r = calculateRecipe(recipe([ing('e', '100', 'g', f)]));
    expect(r.totals.nutrients.sugar).toEqual({ value: dec(0), complete: true });
  });
});

describe('calculateRecipe: unvollständige Daten', () => {
  const rice = food({
    id: 'reis',
    name: 'Reis',
    prices: [purchase('179')],
    nutrients: fullNutrients(),
  });
  const parsley = food({
    id: 'pet',
    name: 'Petersilie',
    prices: [purchase('2000')],
    nutrients: fullNutrients(),
  });

  it('„1 Bund Petersilie“ ohne Umrechnung: Issue, keine stille 0, Teilsumme bleibt', () => {
    const r = calculateRecipe(
      recipe([ing('i1', '200', 'g', rice), ing('i2', '1', 'bund', parsley)]),
    );
    expect(r.issues).toEqual([
      expect.objectContaining({ ingredientId: 'i2', type: 'UNCONVERTIBLE', blocking: true }),
    ]);
    expect(r.completeness).toEqual({ cost: false, nutrition: false, requiredNutrition: false });
    expect(r.totals.costCents).toMatchObject({ complete: false });
    expect(val(r.totals.costCents)).toBe('35.8');
    expect(r.perIngredient[1]).toMatchObject({ baseAmount: null, costCents: null });
    expect(r.derived).toEqual({ proteinPerEuro: null, costPer100gProteinCents: null });
  });

  it('mit Umrechnung am Lebensmittel wird die Zutat berechnet', () => {
    const withBund = { ...parsley, conversions: { bund: dec(30) } };
    const r = calculateRecipe(recipe([ing('i2', '1', 'bund', withBund)]));
    expect(r.issues).toEqual([]);
    expect(val(r.totals.costCents)).toBe('60'); // 30 g × 20 €/kg
  });

  it('nicht zugeordnete Zutat und fehlende Einheit sind Probleme', () => {
    const r = calculateRecipe(recipe([ing('x', '1', 'stueck', null), ing('y', '5', null, rice)]));
    expect(r.issues.map((i) => i.type)).toEqual(['UNASSIGNED_FOOD', 'MISSING_UNIT']);
    expect(r.completeness.cost).toBe(false);
    expect(val(r.totals.costCents)).toBeNull();
    expect(val(r.totals.nutrients.energy_kcal)).toBeNull();
  });

  it('negative Menge ist ein INVALID_AMOUNT-Problem', () => {
    const r = calculateRecipe(recipe([ing('n', '-5', 'g', rice)]));
    expect(r.issues).toEqual([expect.objectContaining({ type: 'INVALID_AMOUNT', blocking: true })]);
  });

  it('fehlender Preis: Kosten unvollständig, Nährwerte vollständig', () => {
    const noPrice = food({ id: 'np', name: 'Dill', nutrients: fullNutrients() });
    const r = calculateRecipe(recipe([ing('a', '100', 'g', noPrice), ing('b', '100', 'g', rice)]));
    expect(r.completeness).toEqual({ cost: false, nutrition: true, requiredNutrition: true });
    expect(r.issues).toEqual([
      expect.objectContaining({ type: 'PRICE_MISSING', ingredientId: 'a' }),
    ]);
    expect(val(r.totals.costCents)).toBe('17.9');
  });

  it('Preisrückfall auf den Referenzpreis wird in der Grundlage ausgewiesen', () => {
    const ref = food({ id: 'z', nutrients: fullNutrients(), referencePriceCentsPerK: dec(250) });
    const r = calculateRecipe(recipe([ing('z', '200', 'g', ref)]));
    expect(val(r.totals.costCents)).toBe('50');
    expect(r.completeness.cost).toBe(true);
    expect(r.perIngredient[0]?.priceBasis).toMatchObject({
      applied: 'reference',
      fellBack: true,
      quality: 'estimated',
    });
  });

  it('die Kostenstrategie wirkt auf alle Zutaten', () => {
    const f = food({
      id: 'p',
      nutrients: fullNutrients(),
      prices: [
        purchase('400', '2026-12-01'),
        { ...purchase('250', '2026-12-08'), isOffer: true, kind: 'other' },
      ],
    });
    const last = calculateRecipe(recipe([ing('p', '1000', 'g', f)]));
    const cheap = calculateRecipe(recipe([ing('p', '1000', 'g', f)], { costStrategy: 'cheapest' }));
    expect(val(last.totals.costCents)).toBe('400');
    expect(val(cheap.totals.costCents)).toBe('250');
    expect(cheap.perIngredient[0]?.priceBasis?.isOffer).toBe(true);
  });
});

describe('calculateRecipe: optionale Zutaten und Zutaten ohne Menge', () => {
  const rice = food({ id: 'r', prices: [purchase('200')], nutrients: fullNutrients() });
  const ham = food({ id: 'h', nutrients: {} });

  it('Salz „nach Geschmack“ ist kein Fehler und zählt nicht', () => {
    const r = calculateRecipe(recipe([ing('a', '100', 'g', rice), ing('salz', null, null, null)]));
    expect(r.issues).toEqual([]);
    expect(r.completeness).toEqual({ cost: true, nutrition: true, requiredNutrition: true });
    expect(r.perIngredient[1]).toMatchObject({ counted: false, baseAmount: null, costCents: null });
  });

  it('optionale Zutat zählt nicht in die Summen und macht nichts unvollständig', () => {
    const r = calculateRecipe(recipe([ing('a', '100', 'g', rice), ing('o', '50', 'g', ham, true)]));
    expect(val(r.totals.costCents)).toBe('20');
    expect(r.completeness).toEqual({ cost: true, nutrition: true, requiredNutrition: true });
    expect(r.issues.every((i) => !i.blocking)).toBe(true);
    expect(r.issues.length).toBeGreaterThan(0);
    expect(r.perIngredient[1]).toMatchObject({ optional: true, counted: false });
  });

  it('leeres Rezept ist vollständig mit Wert 0', () => {
    const r = calculateRecipe(recipe([]));
    expect(r.totals.costCents).toEqual({ value: dec(0), complete: true });
    expect(r.dietFlags).toEqual([]);
  });
});

describe('calculateRecipe: abgeleitete Kennzahlen', () => {
  it('Eiweiß pro Euro und Kosten je 100 g Eiweiß bei vollständigen Daten', () => {
    // 1 Portion: 100 g mit 10 g Eiweiß, Preis 200 ct/kg → 20 ct
    const f = food({ id: 'a', prices: [purchase('200')], nutrients: fullNutrients() });
    const r = calculateRecipe(
      recipe([ing('a', '100', 'g', f)], { servings: dec(1), targetServings: dec(1) }),
    );
    expect(r.derived.proteinPerEuro?.toString()).toBe('50'); // 10 g / 0,20 €
    expect(r.derived.costPer100gProteinCents?.toString()).toBe('200'); // 2,00 € je 100 g Eiweiß
  });

  it('null ohne Eiweiß oder ohne Kosten', () => {
    const noProtein = food({
      id: 'a',
      prices: [purchase('200')],
      nutrients: fullNutrients({ protein: '0' }),
    });
    const r1 = calculateRecipe(recipe([ing('a', '100', 'g', noProtein)]));
    expect(r1.derived.costPer100gProteinCents).toBeNull();
    expect(r1.derived.proteinPerEuro?.toString()).toBe('0');
    const free = food({ id: 'f', prices: [purchase('0')], nutrients: fullNutrients() });
    const r2 = calculateRecipe(recipe([ing('f', '100', 'g', free)]));
    expect(r2.derived.proteinPerEuro).toBeNull();
  });
});

describe('calculateRecipe: Haushaltsmitglieder', () => {
  it('rechnet Standardportion × Faktor', () => {
    const f = food({
      id: 'a',
      prices: [purchase('1000')],
      nutrients: fullNutrients({ energy_kcal: '400' }),
    });
    const r = calculateRecipe(
      recipe([ing('a', '100', 'g', f)], {
        servings: dec(1),
        targetServings: dec(1),
        members: [
          { id: 'erw', portionFactor: dec(1) },
          { id: 'kind', portionFactor: dec('0.5') },
        ],
      }),
    );
    expect(
      r.perMember?.map((m) => [m.memberId, val(m.costCents), val(m.nutrients.energy_kcal)]),
    ).toEqual([
      ['erw', '100', '400'],
      ['kind', '50', '200'],
    ]);
  });

  it('ohne Mitglieder kein perMember; ungültiger Faktor wirft', () => {
    expect(calculateRecipe(recipe([])).perMember).toBeUndefined();
    expect(() =>
      calculateRecipe(recipe([], { members: [{ id: 'x', name: 'X', portionFactor: dec(0) }] })),
    ).toThrow(RangeError);
  });
});

describe('calculateRecipe: Ernährungsform', () => {
  const veg = food({ id: 'v', dietFlags: flags('vegetarian', 'vegan'), nutrients: {} });
  const milk = food({ id: 'm', dietFlags: flags('vegetarian'), nutrients: {} });
  const meat = food({ id: 'f', dietFlags: [], nutrients: {} });

  it('Schnittmenge der Flags aller Zutaten', () => {
    expect(
      calculateRecipe(recipe([ing('1', '1', 'g', veg), ing('2', '1', 'g', veg)])).dietFlags,
    ).toEqual(['vegetarian', 'vegan']);
    expect(
      calculateRecipe(recipe([ing('1', '1', 'g', veg), ing('2', '1', 'g', milk)])).dietFlags,
    ).toEqual(['vegetarian']);
    expect(
      calculateRecipe(recipe([ing('1', '1', 'g', veg), ing('2', '1', 'g', meat)])).dietFlags,
    ).toEqual([]);
  });

  it('eine nicht zugeordnete Zutat verhindert jede Behauptung', () => {
    expect(
      calculateRecipe(recipe([ing('1', '1', 'g', veg), ing('2', null, null, null)])).dietFlags,
    ).toEqual([]);
  });

  it('auch optionale Zutaten zählen für die Ernährungsform', () => {
    expect(
      calculateRecipe(recipe([ing('1', '1', 'g', veg), ing('2', '1', 'g', meat, true)])).dietFlags,
    ).toEqual([]);
  });
});

describe('calculateRecipe: Reproduzierbarkeit', () => {
  it('gleiche Eingabe ergibt gleiches Ergebnis; Stichtag ist Teil der Eingabe', () => {
    const a = calculateRecipe(recipe(sddExample()));
    const b = calculateRecipe(recipe(sddExample()));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(ASOF).toBe('2026-12-14');
    expect(CALC_VERSION).toBeGreaterThanOrEqual(1);
  });
});
