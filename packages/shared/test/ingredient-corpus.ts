import type { UnitCode } from '../src/units.js';

/**
 * Testkorpus: reale Zutatenzeilen aus deutschen Rezepten (Form wie in Kochbüchern und Blogs),
 * mit der erwarteten Zerlegung. `prep` wird nur geprüft, wenn angegeben.
 * Akzeptanz (Plan T10): mindestens 90 % der Zeilen in Menge, Einheit und Name korrekt.
 */
export interface CorpusCase {
  line: string;
  amount: number | null;
  unit: UnitCode | null;
  name: string;
  prep?: string | null;
  optional?: boolean;
}

const c = (
  line: string,
  amount: number | null,
  unit: UnitCode | null,
  name: string,
  extra: Partial<Pick<CorpusCase, 'prep' | 'optional'>> = {},
): CorpusCase => ({ line, amount, unit, name, ...extra });

export const CORPUS: CorpusCase[] = [
  // --- Grundformen mit Gewicht und Volumen
  c('200 g Mehl', 200, 'g', 'Mehl'),
  c('500g Hackfleisch', 500, 'g', 'Hackfleisch'),
  c('1 kg Kartoffeln', 1, 'kg', 'Kartoffeln'),
  c('250 ml Milch', 250, 'ml', 'Milch'),
  c('1 l Gemüsebrühe', 1, 'l', 'Gemüsebrühe'),
  c('1,5 l Wasser', 1.5, 'l', 'Wasser'),
  c('0,5 l Sahne', 0.5, 'l', 'Sahne'),
  c('125 g Butter', 125, 'g', 'Butter'),
  c('100 gr Zucker', 100, 'g', 'Zucker'),
  c('30 ml Zitronensaft', 30, 'ml', 'Zitronensaft'),
  c('2 cl Rum', 2, 'cl', 'Rum'),
  c('1.000 g Quark', 1000, 'g', 'Quark'),
  c('1 Pfund Spargel', 500, 'g', 'Spargel'),
  c('250 Gramm Nudeln', 250, 'g', 'Nudeln'),
  c('2 Liter Wasser', 2, 'l', 'Wasser'),
  // --- Haushaltsmaße
  c('1 EL Olivenöl', 1, 'el', 'Olivenöl'),
  c('2 TL Salz', 2, 'tl', 'Salz'),
  c('3 EL Zucker', 3, 'el', 'Zucker'),
  c('2 Esslöffel Honig', 2, 'el', 'Honig'),
  c('1 Teelöffel Zimt', 1, 'tl', 'Zimt'),
  c('1 Tasse Reis', 1, 'tasse', 'Reis'),
  c('2 Tassen Mehl', 2, 'tasse', 'Mehl'),
  c('1 Prise Salz', 1, 'prise', 'Salz'),
  c('2 Prisen Muskat', 2, 'prise', 'Muskat'),
  c('1 Msp. Zimt', 1, 'prise', 'Zimt'),
  c('1 Handvoll Rucola', 1, 'handvoll', 'Rucola'),
  c('2 EL. Senf', 2, 'el', 'Senf'),
  c('1 gestr. TL Backpulver', 1, 'tl', 'Backpulver', { prep: 'gestr' }),
  c('1 gehäufter EL Mehl', 1, 'el', 'Mehl', { prep: 'gehäufter' }),
  // --- Brüche, Dezimalzahlen, Bereiche
  c('½ TL Kümmel', 0.5, 'tl', 'Kümmel'),
  c('1 ½ EL Olivenöl, extra vergine', 1.5, 'el', 'Olivenöl', { prep: 'extra vergine' }),
  c('1/2 Zitrone', 0.5, 'stueck', 'Zitrone'),
  c('1 1/2 TL Paprikapulver', 1.5, 'tl', 'Paprikapulver'),
  c('¼ l Milch', 0.25, 'l', 'Milch'),
  c('3/4 Tasse Zucker', 0.75, 'tasse', 'Zucker'),
  c('2-3 Zwiebeln, gewürfelt', 2.5, 'stueck', 'Zwiebeln', { prep: 'gewürfelt' }),
  c('2 - 3 EL Öl', 2.5, 'el', 'Öl'),
  c('200-250 g Spinat', 225, 'g', 'Spinat'),
  c('1 bis 2 Knoblauchzehen', 1.5, 'zehe', 'Knoblauch'),
  c('2,5 EL Sojasauce', 2.5, 'el', 'Sojasauce'),
  c('1.5 l Brühe', 1.5, 'l', 'Brühe'),
  c('⅓ Tasse Zucker', 0.333, 'tasse', 'Zucker'),
  c('ca. 200 g Nudeln', 200, 'g', 'Nudeln'),
  c('circa 1 l Wasser', 1, 'l', 'Wasser'),
  // --- Stückangaben ohne Einheit
  c('2 Zwiebeln', 2, 'stueck', 'Zwiebeln'),
  c('3 Eier', 3, 'stueck', 'Eier'),
  c('4 Tomaten', 4, 'stueck', 'Tomaten'),
  c('1 Zitrone', 1, 'stueck', 'Zitrone'),
  c('2 Karotten', 2, 'stueck', 'Karotten'),
  c('1 rote Paprika', 1, 'stueck', 'rote Paprika'),
  c('1 Stück Ingwer', 1, 'stueck', 'Ingwer'),
  c('2 Stk. Knoblauch', 2, 'stueck', 'Knoblauch'),
  c('1 große Zwiebel', 1, 'stueck', 'Zwiebel', { prep: 'große' }),
  c('2 kleine Zucchini', 2, 'stueck', 'Zucchini', { prep: 'kleine' }),
  c('1 mittelgroße Kartoffel', 1, 'stueck', 'Kartoffel', { prep: 'mittelgroße' }),
  c('einen Apfel', 1, 'stueck', 'Apfel'),
  c('zwei Eier', 2, 'stueck', 'Eier'),
  c('eine Zwiebel', 1, 'stueck', 'Zwiebel'),
  c('ein halber Blumenkohl', 0.5, 'stueck', 'Blumenkohl'),
  c('eine halbe Gurke', 0.5, 'stueck', 'Gurke'),
  c('drei Äpfel', 3, 'stueck', 'Äpfel'),
  // --- Verpackungen und Zählwörter
  c('1 Dose Tomaten', 1, 'dose', 'Tomaten'),
  c('1 Dose Kidneybohnen (400 g)', 1, 'dose', 'Kidneybohnen', { prep: '400 g' }),
  c('1 Bund Petersilie', 1, 'bund', 'Petersilie'),
  c('2 Bund Frühlingszwiebeln', 2, 'bund', 'Frühlingszwiebeln'),
  c('1 Pck. Vanillezucker', 1, 'packung', 'Vanillezucker'),
  c('2 Päckchen Backpulver', 2, 'packung', 'Backpulver'),
  c('1 Becher Sahne', 1, 'becher', 'Sahne'),
  c('1 Glas Rotkohl', 1, 'glas', 'Rotkohl'),
  c('4 Scheiben Toastbrot', 4, 'scheibe', 'Toastbrot'),
  c('3 Zehen Knoblauch', 3, 'zehe', 'Knoblauch'),
  c('2 Knoblauchzehen', 2, 'zehe', 'Knoblauch'),
  c('1 Knoblauchzehe, fein gehackt', 1, 'zehe', 'Knoblauch', { prep: 'fein gehackt' }),
  c('1 Stange Lauch', 1, 'stueck', 'Lauch', { prep: 'Stange' }),
  c('2 Zweige Thymian', 2, 'stueck', 'Thymian', { prep: 'Zweige' }),
  c('3 Blätter Salbei', 3, 'stueck', 'Salbei', { prep: 'Blätter' }),
  c('1 Kopf Blumenkohl', 1, 'stueck', 'Blumenkohl', { prep: 'Kopf' }),
  c('1 Bund von der glatten Petersilie', 1, 'bund', 'der glatten Petersilie'),
  c('½ Bund Schnittlauch', 0.5, 'bund', 'Schnittlauch'),
  c('ein halbes Bund Dill', 0.5, 'bund', 'Dill'),
  // --- Zusätze nach Komma, in Klammern, am Ende
  c('2 Zwiebeln (gewürfelt)', 2, 'stueck', 'Zwiebeln', { prep: 'gewürfelt' }),
  c('200 g Möhren, geraspelt', 200, 'g', 'Möhren', { prep: 'geraspelt' }),
  c('500 g Dosentomaten gehackt', 500, 'g', 'Dosentomaten', { prep: 'gehackt' }),
  c('1 Zwiebel fein gehackt', 1, 'stueck', 'Zwiebel', { prep: 'fein gehackt' }),
  c('250 g Champignons, in Scheiben', 250, 'g', 'Champignons', { prep: 'in Scheiben' }),
  c('100 g Parmesan, frisch gerieben', 100, 'g', 'Parmesan', { prep: 'frisch gerieben' }),
  c('200 g Butter, zimmerwarm', 200, 'g', 'Butter', { prep: 'zimmerwarm' }),
  c('1 Paprika (rot)', 1, 'stueck', 'Paprika', { prep: 'rot' }),
  c('300 g Mehl (Type 405)', 300, 'g', 'Mehl', { prep: 'Type 405' }),
  c('400 g Hähnchenbrust, in Streifen geschnitten', 400, 'g', 'Hähnchenbrust', {
    prep: 'in Streifen geschnitten',
  }),
  // --- ohne Menge: kein Fehler, keine Kosten
  c('Salz', null, null, 'Salz'),
  c('Pfeffer', null, null, 'Pfeffer'),
  c('Salz und Pfeffer', null, null, 'Salz und Pfeffer'),
  c('Salz, Pfeffer', null, null, 'Salz und Pfeffer'),
  c('Salz nach Geschmack', null, null, 'Salz'),
  c('etwas Olivenöl', null, null, 'Olivenöl'),
  c('etwas Mehl zum Bestäuben', null, null, 'Mehl', { prep: 'zum Bestäuben' }),
  c('Pfeffer, frisch gemahlen', null, null, 'Pfeffer', { prep: 'frisch gemahlen' }),
  c('ein Schuss Milch', null, null, 'Milch', { prep: '1 Schuss' }),
  c('1 Spritzer Zitronensaft', null, null, 'Zitronensaft', { prep: '1 Spritzer' }),
  c('Petersilie zum Garnieren', null, null, 'Petersilie', { prep: 'zum Garnieren' }),
  c('nach Belieben Chiliflocken', null, null, 'Chiliflocken'),
  c('ein paar Basilikumblätter', null, null, 'Basilikumblätter'),
  // --- optional
  c('1 Chilischote (optional)', 1, 'stueck', 'Chilischote', { optional: true }),
  c('evtl. 1 EL Honig', 1, 'el', 'Honig', { optional: true }),
  c('50 g Walnüsse, optional', 50, 'g', 'Walnüsse', { optional: true }),
  // --- Aufzählungszeichen, Leerraum, Schreibweisen
  c('- 200 g Zucker', 200, 'g', 'Zucker'),
  c('• 2 Eier', 2, 'stueck', 'Eier'),
  c('  250   g   Mehl  ', 250, 'g', 'Mehl'),
  c('250 G Mehl', 250, 'g', 'Mehl'),
  c('2 EL OLIVENÖL', 2, 'el', 'OLIVENÖL'),
  c('200 g Gouda, gerieben', 200, 'g', 'Gouda', { prep: 'gerieben' }),
  c('1 TL Salz, gestrichen', 1, 'tl', 'Salz', { prep: 'gestrichen' }),
];
