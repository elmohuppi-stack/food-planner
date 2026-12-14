import { describe, expect, it } from 'vitest';
import {
  composeRawText,
  emptyRow,
  matchStatus,
  rowsFromParsed,
  toPayload,
  type IngredientRow,
} from '../src/lib/ingredient-rows';
import { move } from '../src/lib/list';
import { factorFor, householdTarget, scaledAmount } from '../src/lib/scaling';
import { numberParam, withParams } from '../src/lib/url-state';
import type { ParsedLine } from '../src/lib/api/types';

const line = (over: Partial<ParsedLine>): ParsedLine => ({
  index: 0,
  kind: 'ingredient',
  raw: '',
  amount: null,
  amountRange: null,
  unit: null,
  unitInferred: false,
  name: '',
  preparation: null,
  optional: false,
  approximate: false,
  parts: [],
  warnings: [],
  candidates: [],
  selectedFoodId: null,
  ...over,
});

const cand = (id: string, name: string, score = 0.9) => ({
  foodId: id,
  name,
  baseUnit: 'g' as const,
  score,
  matchedAlias: null,
});

describe('move', () => {
  it('verschiebt Elemente und ändert das Original nicht', () => {
    const a = ['a', 'b', 'c', 'd'];
    expect(move(a, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(move(a, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(a).toEqual(['a', 'b', 'c', 'd']);
  });
  it('ignoriert ungültige Positionen', () => {
    expect(move(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
    expect(move(['a', 'b'], -1, 0)).toEqual(['a', 'b']);
    expect(move(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});

describe('rowsFromParsed', () => {
  it('übernimmt Überschriften als Gruppe und lässt leere Zeilen weg', () => {
    const rows = rowsFromParsed([
      line({ kind: 'heading', name: 'Für die Soße:' }),
      line({
        raw: '2 EL Öl',
        amount: 2,
        unit: 'el',
        name: 'Öl',
        candidates: [cand('f1', 'Olivenöl')],
      }),
      line({ kind: 'empty' }),
      line({ raw: '1,5 kg Mehl', amount: 1.5, unit: 'kg', name: 'Mehl' }),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      groupLabel: 'Für die Soße',
      amount: '2',
      unit: 'el',
      name: 'Öl',
      foodId: null,
    });
    expect(rows[1]).toMatchObject({ groupLabel: 'Für die Soße', amount: '1,5', unit: 'kg' });
  });

  it('wählt automatisch vorgeschlagene Lebensmittel vor', () => {
    const [row] = rowsFromParsed([
      line({
        raw: '250 g Quark',
        amount: 250,
        unit: 'g',
        name: 'Quark',
        candidates: [cand('f1', 'Magerquark')],
        selectedFoodId: 'f1',
      }),
    ]);
    expect(row).toMatchObject({
      foodId: 'f1',
      foodName: 'Magerquark',
      confirmed: false,
      dirty: false,
    });
  });
});

describe('matchStatus', () => {
  const base = (over: Partial<IngredientRow>): IngredientRow => ({
    ...emptyRow(),
    name: 'x',
    ...over,
  });
  it('grün, gelb, rot, leer', () => {
    expect(matchStatus(base({ foodId: 'f' }))).toBe('sure');
    expect(matchStatus(base({ candidates: [cand('f', 'F')] }))).toBe('check');
    expect(matchStatus(base({}))).toBe('unknown');
    expect(matchStatus(base({ name: ' ' }))).toBe('none');
  });
});

describe('composeRawText', () => {
  it('bildet die Zeile aus den Feldern', () => {
    expect(
      composeRawText({ amount: '250', unit: 'g', name: 'Magerquark', preparation: 'kalt' }),
    ).toBe('250 g Magerquark, kalt');
    expect(composeRawText({ amount: '', unit: '', name: 'Salz', preparation: '' })).toBe('Salz');
    expect(composeRawText({ amount: '2', unit: '', name: 'Zwiebeln', preparation: '' })).toBe(
      '2 Zwiebeln',
    );
  });
});

describe('toPayload', () => {
  it('behält den Originaltext, solange nichts geändert wurde', () => {
    const [row] = rowsFromParsed([
      line({ raw: '2-3 Zwiebeln', amount: 2.5, unit: 'stueck', name: 'Zwiebeln' }),
    ]);
    expect(toPayload(row!)).toEqual({
      payload: {
        rawText: '2-3 Zwiebeln',
        groupLabel: null,
        foodId: null,
        amount: 2.5,
        unit: 'stueck',
        preparation: null,
        optional: false,
      },
    });
  });
  it('bildet den Text neu, wenn geändert; ohne Menge keine Einheit', () => {
    const row = { ...emptyRow(), amount: '', unit: 'g' as const, name: 'Salz', optional: true };
    expect(toPayload(row)).toMatchObject({
      payload: { rawText: 'Salz', amount: null, unit: null, optional: true },
    });
  });
  it('meldet ungültige Mengen und leere Zeilen', () => {
    expect(toPayload({ ...emptyRow(), amount: 'viel', name: 'Mehl' })).toEqual({
      error: 'Ungültige Menge „viel“.',
    });
    expect(toPayload({ ...emptyRow(), amount: '-1', name: 'Mehl' })).toMatchObject({
      error: expect.any(String),
    });
    expect(toPayload(emptyRow())).toEqual({ error: 'Die Zeile ist leer.' });
  });
});

describe('withParams', () => {
  it('setzt, ändert und entfernt Parameter', () => {
    expect(withParams('', { q: 'Quark' })).toBe('?q=Quark');
    expect(withParams('?q=Quark&diet=vegan', { diet: '' })).toBe('?q=Quark');
    expect(withParams('?q=Quark', { favorit: true, q: null })).toBe('?favorit=1');
    expect(withParams('?favorit=1', { favorit: false })).toBe('');
  });
  it('springt bei Filteränderung auf Seite 1, außer beim Blättern', () => {
    expect(withParams('?seite=3&q=a', { q: 'b' })).toBe('?q=b');
    expect(withParams('?q=a', { seite: 3 })).toBe('?q=a&seite=3');
    expect(withParams('?q=a&seite=3', { seite: 1 })).toBe('?q=a');
  });
});

describe('numberParam', () => {
  it('liest nichtnegative Zahlen, sonst undefined', () => {
    const p = new URLSearchParams('a=1,5&b=x&c=&d=-2&e=0');
    expect(numberParam(p, 'a')).toBe(1.5);
    expect(numberParam(p, 'b')).toBeUndefined();
    expect(numberParam(p, 'c')).toBeUndefined();
    expect(numberParam(p, 'd')).toBeUndefined();
    expect(numberParam(p, 'e')).toBe(0);
    expect(numberParam(p, 'zzz')).toBeUndefined();
  });
});

describe('Skalierung', () => {
  it('faktor und skalierte Mengen', () => {
    expect(factorFor(4, 6)).toBe(1.5);
    expect(factorFor(4, 0)).toBe(1);
    expect(scaledAmount(250, 'g', 1.5)).toBe('375 g');
    expect(scaledAmount(1, 'el', 1.5)).toBe('1,5 EL');
    expect(scaledAmount(0.5, 'tl', 1)).toBe('0,5 TL');
    expect(scaledAmount(0.125, 'g', 1)).toBe('0,13 g');
    expect(scaledAmount(null, 'g', 2)).toBeNull();
    expect(scaledAmount(2, null, 1.5)).toBe('3');
  });
  it('Haushaltsportionen zählen nur aktive Mitglieder', () => {
    expect(
      householdTarget([
        { portionFactor: 1, active: true },
        { portionFactor: 0.6, active: true },
        { portionFactor: 1, active: false },
      ]),
    ).toBe(1.6);
    expect(householdTarget([])).toBe(0);
  });
});
