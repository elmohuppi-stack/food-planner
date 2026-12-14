import { describe, expect, it } from 'vitest';
import { dec } from '../src/index.js';

describe('Decimal-Arithmetik', () => {
  it('hat keine Gleitkommafehler', () => {
    expect(dec('0.1').plus('0.2').toString()).toBe('0.3');
    expect(dec('0.358').plus('3.596').plus('0.6').plus('0.5').plus('0.1').toString()).toBe('5.154');
  });

  it('rundet kaufmännisch (half-up)', () => {
    expect(dec('2.675').toDecimalPlaces(2).toString()).toBe('2.68');
    expect(dec('0.125').toDecimalPlaces(2).toString()).toBe('0.13');
  });
});
