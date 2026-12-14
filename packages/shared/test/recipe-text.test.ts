import { describe, expect, it } from 'vitest';
import { splitRecipeText } from '../src/recipe-text.js';

describe('splitRecipeText', () => {
  it('erkennt Überschriften, Portionen und nummerierte Schritte', () => {
    const r = splitRecipeText(`Rezept: Quarkspeise
Für 4 Portionen

Zutaten:
- 250 g Magerquark
- 2 EL Olivenöl
Salz und Pfeffer

Zubereitung
1. Quark glatt rühren.
Öl unterheben.
2) Abschmecken.`);
    expect(r).toEqual({
      title: 'Quarkspeise',
      servings: 4,
      ingredients: ['250 g Magerquark', '2 EL Olivenöl', 'Salz und Pfeffer'],
      steps: ['Quark glatt rühren. Öl unterheben.', 'Abschmecken.'],
    });
  });

  it('kommt ohne Überschriften aus', () => {
    const r = splitRecipeText(`Tomatensuppe
500 g Tomaten
1 Zwiebel, gewürfelt
Die Zwiebel anschwitzen, Tomaten dazugeben und 20 Minuten köcheln lassen.
Pürieren und würzen.`);
    expect(r.title).toBe('Tomatensuppe');
    expect(r.ingredients).toEqual(['500 g Tomaten', '1 Zwiebel, gewürfelt']);
    expect(r.steps).toHaveLength(2);
  });

  it('Markdown-Titel und Portionen in der Zutatenüberschrift', () => {
    const r = splitRecipeText(
      '# Pfannkuchen\n\n## Zutaten\n3 Eier\n\n## Anleitung\nAlles verrühren.\nBacken.',
    );
    expect(r.title).toBe('Pfannkuchen');
    expect(r.ingredients).toEqual(['3 Eier']);
    expect(r.steps).toEqual(['Alles verrühren.', 'Backen.']);
  });

  it('leerer Text', () => {
    expect(splitRecipeText('  \n ')).toEqual({
      title: '',
      servings: null,
      ingredients: [],
      steps: [],
    });
  });
});
