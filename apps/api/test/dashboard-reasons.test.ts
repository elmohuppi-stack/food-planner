import { describe, expect, it } from 'vitest';
import { reasonsOf } from '../src/modules/dashboard/routes.js';

describe('reasonsOf', () => {
  it('fasst blockierende Hinweise zu Gründen zusammen', () => {
    expect(
      reasonsOf([
        { type: 'PRICE_MISSING', ingredientId: 'a', blocking: true },
        { type: 'PRICE_MISSING', ingredientId: 'b', blocking: true },
        { type: 'NUTRIENT_MISSING', ingredientId: 'a', nutrient: 'protein', blocking: true },
        { type: 'NUTRIENT_MISSING', ingredientId: 'a', nutrient: 'fat', blocking: true },
        { type: 'UNASSIGNED_FOOD', ingredientId: 'c', blocking: true },
        { type: 'MISSING_UNIT', ingredientId: 'd', blocking: true },
        { type: 'UNCONVERTIBLE', ingredientId: 'e', blocking: true },
      ]),
    ).toEqual([
      { code: 'PRICE_MISSING', count: 2 },
      { code: 'NUTRIENT_MISSING', count: 1 },
      { code: 'UNASSIGNED_FOOD', count: 1 },
      { code: 'UNCONVERTIBLE', count: 2 },
    ]);
  });

  it('ignoriert nicht blockierende Hinweise und optionale Nährwerte', () => {
    expect(
      reasonsOf([
        { type: 'PRICE_MISSING', blocking: false },
        { type: 'NUTRIENT_MISSING', nutrient: 'sugar', blocking: true },
      ]),
    ).toEqual([]);
  });

  it('verträgt unerwartete Daten', () => {
    expect(reasonsOf(null)).toEqual([]);
    expect(reasonsOf({})).toEqual([]);
  });
});
