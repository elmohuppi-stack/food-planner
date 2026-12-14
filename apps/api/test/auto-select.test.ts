import { describe, expect, it } from 'vitest';
import { autoSelect, type FoodCandidate } from '../src/modules/ingredients/matching.js';

const c = (foodId: string, score: number): FoodCandidate => ({
  foodId,
  name: foodId,
  baseUnit: 'g',
  score,
  matchedAlias: null,
});

describe('autoSelect', () => {
  it('wählt einen klar besten Treffer', () => {
    expect(autoSelect([c('a', 0.8), c('b', 0.5)])).toBe('a');
  });
  it('wählt nichts bei knappem Abstand oder zu niedrigem Score', () => {
    expect(autoSelect([c('a', 0.8), c('b', 0.75)])).toBeNull();
    expect(autoSelect([c('a', 0.5)])).toBeNull();
    expect(autoSelect([])).toBeNull();
  });
  it('exakter Treffer gewinnt auch gegen 0,9 (Gleitkomma-Grenze: 1 − 0,9 < 0,1)', () => {
    expect(autoSelect([c('Tomate', 1), c('Passierte Tomaten', 0.9)])).toBe('Tomate');
  });
  it('zwei exakte Treffer bleiben uneindeutig', () => {
    expect(autoSelect([c('a', 1), c('b', 1)])).toBeNull();
  });
});
