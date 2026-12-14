import { describe, expect, it } from 'vitest';
import { parseIngredientLine } from '../src/ingredient-parser.js';
import { CORPUS } from './ingredient-corpus.js';

describe('Testkorpus', () => {
  it('enthält mindestens 80 Zeilen', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(80);
  });

  it('zerlegt mindestens 90 % in Menge, Einheit und Name korrekt (Abnahme T10)', () => {
    const failures: string[] = [];
    for (const k of CORPUS) {
      const p = parseIngredientLine(k.line);
      const ok =
        p.amount === k.amount &&
        p.unit === k.unit &&
        p.name === k.name &&
        (k.prep === undefined || p.preparation === k.prep) &&
        (k.optional === undefined || p.optional === k.optional);
      if (!ok) {
        failures.push(
          `„${k.line}“ → ${JSON.stringify({ a: p.amount, u: p.unit, n: p.name, p: p.preparation, o: p.optional })}, erwartet ${JSON.stringify({ a: k.amount, u: k.unit, n: k.name, p: k.prep, o: k.optional })}`,
        );
      }
    }
    // Die Hürde im Plan sind 90 %. Der Korpus soll aber vollständig bestehen, damit eine
    // Regression sofort mit der betroffenen Zeile sichtbar wird.
    expect(failures).toEqual([]);
    expect((CORPUS.length - failures.length) / CORPUS.length).toBeGreaterThanOrEqual(0.9);
  });
});

describe('Zusatzinformationen', () => {
  it('Bereiche behalten Grenzen, Mittelwert ist die Menge', () => {
    const p = parseIngredientLine('2-3 Zwiebeln, gewürfelt');
    expect(p).toMatchObject({ amount: 2.5, amountRange: [2, 3], raw: '2-3 Zwiebeln, gewürfelt' });
    expect(parseIngredientLine('3 - 2 EL Öl').amountRange).toEqual([2, 3]);
    expect(parseIngredientLine('200 g Mehl').amountRange).toBeNull();
  });

  it('markiert angenommenes Stück und „ca.“', () => {
    expect(parseIngredientLine('2 Zwiebeln')).toMatchObject({ unit: 'stueck', unitInferred: true });
    expect(parseIngredientLine('2 Stück Zwiebeln').unitInferred).toBe(false);
    expect(parseIngredientLine('ca. 200 g Nudeln').approximate).toBe(true);
    expect(parseIngredientLine('200 g Nudeln').approximate).toBe(false);
  });

  it('„Salz und Pfeffer“ liefert die Einzelzutaten, „Olivenöl, extra vergine“ nicht', () => {
    expect(parseIngredientLine('Salz und Pfeffer').parts).toEqual(['Salz', 'Pfeffer']);
    expect(parseIngredientLine('Salz, Pfeffer, Paprika').parts).toEqual([
      'Salz',
      'Pfeffer',
      'Paprika',
    ]);
    expect(parseIngredientLine('etwas Olivenöl, extra vergine').parts).toEqual([]);
    expect(parseIngredientLine('Zucker, fein').parts).toEqual([]);
    expect(parseIngredientLine('2 EL Salz und Pfeffer').parts).toEqual([]);
  });

  it('Zwischenüberschriften und leere Zeilen', () => {
    expect(parseIngredientLine('Für die Soße:')).toMatchObject({
      kind: 'heading',
      name: 'Für die Soße',
    });
    expect(parseIngredientLine('Für den Teig')).toMatchObject({
      kind: 'heading',
      name: 'Für den Teig',
    });
    expect(parseIngredientLine('Für 4 Personen').kind).toBe('ingredient');
    expect(parseIngredientLine('   ').kind).toBe('empty');
    expect(parseIngredientLine('')).toMatchObject({ kind: 'empty', amount: null });
  });

  it('Zeilen ohne Namen werden gemeldet statt geraten', () => {
    expect(parseIngredientLine('200 g').warnings).toEqual(['NO_NAME']);
    expect(parseIngredientLine('200 g Mehl').warnings).toEqual([]);
  });

  it('Unicode-Brüche, geschützte Leerzeichen und Tausenderpunkt', () => {
    expect(parseIngredientLine('1½ EL Öl')).toMatchObject({ amount: 1.5, unit: 'el' });
    expect(parseIngredientLine('250\u00a0g Mehl')).toMatchObject({
      amount: 250,
      unit: 'g',
      name: 'Mehl',
    });
    expect(parseIngredientLine('1.250 g Mehl').amount).toBe(1250);
    expect(parseIngredientLine('1,250 kg Mehl').amount).toBe(1.25);
  });

  it('ist deterministisch und wirft nie', () => {
    for (const line of [
      '',
      '???',
      '½',
      '- ',
      '()',
      '1 (',
      '999999999999 g X',
      'ca.',
      '2-',
      '¼¼¼',
    ]) {
      expect(() => parseIngredientLine(line)).not.toThrow();
      expect(parseIngredientLine(line)).toEqual(parseIngredientLine(line));
    }
  });
});
