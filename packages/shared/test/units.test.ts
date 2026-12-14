import { describe, expect, it } from 'vitest';
import { UNIT_CODES, UNITS, isUnitCode, normalizeUnitText, parseUnit } from '../src/index.js';

describe('Einheitenkatalog', () => {
  it('hat zu jedem Code einen Eintrag mit passendem code-Feld', () => {
    for (const code of UNIT_CODES) expect(UNITS[code].code).toBe(code);
  });

  it('lebensmittelspezifische Einheiten haben weder Dimension noch Faktor', () => {
    for (const code of UNIT_CODES) {
      const u = UNITS[code];
      if (u.kind === 'food_specific') {
        expect(u.dimension).toBeNull();
        expect(u.factor).toBeNull();
      } else {
        expect(u.dimension).not.toBeNull();
        expect(u.factor).not.toBeNull();
      }
    }
  });

  it('Aliase sind normalisiert und eindeutig', () => {
    const seen = new Map<string, string>();
    for (const code of UNIT_CODES) {
      for (const alias of UNITS[code].aliases) {
        expect(normalizeUnitText(alias)).toBe(alias);
        expect(seen.get(alias), `Alias „${alias}“ doppelt`).toBeUndefined();
        seen.set(alias, code);
      }
    }
  });

  it('isUnitCode unterscheidet Codes von anderem Text', () => {
    expect(isUnitCode('el')).toBe(true);
    expect(isUnitCode('EL')).toBe(false);
    expect(isUnitCode('foo')).toBe(false);
  });
});

describe('parseUnit', () => {
  it.each([
    ['Gramm', 'g'],
    ['gr.', 'g'],
    ['KG', 'kg'],
    ['Liter', 'l'],
    ['Esslöffel', 'el'],
    ['EL.', 'el'],
    ['Teelöffel', 'tl'],
    ['Stk.', 'stueck'],
    ['St.', 'stueck'],
    ['Stück', 'stueck'],
    ['Pck.', 'packung'],
    ['Pkg.', 'packung'],
    ['Knoblauchzehe', 'zehe'],
    ['  Bund  ', 'bund'],
    ['Hand voll', 'handvoll'],
  ])('erkennt %s als %s', (text, code) => {
    expect(parseUnit(text)).toBe(code);
  });

  it('gibt bei unbekanntem Text null zurück statt zu raten', () => {
    expect(parseUnit('Schuss')).toBeNull();
    expect(parseUnit('')).toBeNull();
    expect(parseUnit('Zwiebel')).toBeNull();
  });
});
