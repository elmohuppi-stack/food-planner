import { describe, expect, it } from 'vitest';
import {
  dec,
  formatAmount,
  formatEuroFromCents,
  formatNumber,
  formatQuantity,
} from '../src/index.js';

const nbsp = (s: string) => s.replace(new RegExp(String.fromCharCode(160), 'g'), ' ');

describe('Formatierung (de-DE)', () => {
  it('formatNumber nutzt Komma und feste Nachkommastellen', () => {
    expect(formatNumber('2.5', 2)).toBe('2,50');
    expect(formatNumber('1234.567', 1)).toBe('1.234,6');
  });

  it('formatQuantity lässt überflüssige Nachkommastellen weg', () => {
    expect(formatQuantity('200')).toBe('200');
    expect(formatQuantity('1.5')).toBe('1,5');
    expect(formatQuantity('27.34')).toBe('27,3');
  });

  it('formatEuroFromCents rundet erst bei der Anzeige', () => {
    expect(nbsp(formatEuroFromCents('128.85'))).toBe('1,29 €');
    expect(nbsp(formatEuroFromCents('515.4'))).toBe('5,15 €');
    expect(nbsp(formatEuroFromCents('0'))).toBe('0,00 €');
  });

  it('Summe aus ungerundeten Zeilen: 5,15 € statt 5,16 € aus gerundeten Zeilen', () => {
    const lines = ['35.8', '359.6', '60', '50', '10'];
    const exact = lines.reduce((sum, c) => sum.plus(c), dec(0));
    expect(exact.toString()).toBe('515.4');
    expect(nbsp(formatEuroFromCents(exact))).toBe('5,15 €');
    const sumOfRounded = lines.reduce((sum, c) => sum + Math.round(Number(c)), 0);
    expect(sumOfRounded).toBe(516);
  });

  it('formatAmount hängt die Anzeigeeinheit an', () => {
    expect(formatAmount('200', 'g')).toBe('200 g');
    expect(formatAmount('1.5', 'el')).toBe('1,5 EL');
    expect(formatAmount('2', 'stueck')).toBe('2 Stück');
  });
});
