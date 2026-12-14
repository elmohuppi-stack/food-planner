/**
 * Einheitenkatalog (docs/implementation-plan.md, Kap. 4.2).
 *
 * Jede Einheit gehört zu einer Dimension (Masse, Volumen, Anzahl) oder ist rein
 * lebensmittelspezifisch (Bund, Dose, …) und lässt sich nur über eine Umrechnung
 * am Lebensmittel in Gramm oder Milliliter überführen.
 */

export type Dimension = 'mass' | 'volume' | 'count';

/** fixed: physikalisch fest. household: Haushaltsmaß mit festem Richtwert. food_specific: nur über Lebensmittel. */
export type UnitKind = 'fixed' | 'household' | 'food_specific';

export const UNIT_CODES = [
  'mg',
  'g',
  'kg',
  'ml',
  'cl',
  'l',
  'tl',
  'el',
  'tasse',
  'prise',
  'stueck',
  'bund',
  'dose',
  'packung',
  'scheibe',
  'zehe',
  'becher',
  'glas',
  'handvoll',
] as const;

export type UnitCode = (typeof UNIT_CODES)[number];

export interface UnitDef {
  code: UnitCode;
  label: string;
  /** null bei lebensmittelspezifischen Einheiten */
  dimension: Dimension | null;
  /** Faktor zur Basis (g, ml bzw. Stück) als Dezimalstring; null bei lebensmittelspezifischen Einheiten */
  factor: string | null;
  kind: UnitKind;
  /** Schreibweisen für den Zutaten-Parser, bereits normalisiert (siehe normalizeUnitText) */
  aliases: readonly string[];
}

const def = (
  code: UnitCode,
  label: string,
  dimension: Dimension | null,
  factor: string | null,
  kind: UnitKind,
  aliases: readonly string[],
): UnitDef => ({ code, label, dimension, factor, kind, aliases });

export const UNITS: Readonly<Record<UnitCode, UnitDef>> = {
  mg: def('mg', 'mg', 'mass', '0.001', 'fixed', ['mg', 'milligramm']),
  g: def('g', 'g', 'mass', '1', 'fixed', ['g', 'gr', 'gramm']),
  kg: def('kg', 'kg', 'mass', '1000', 'fixed', ['kg', 'kilo', 'kilogramm']),
  ml: def('ml', 'ml', 'volume', '1', 'fixed', ['ml', 'milliliter']),
  cl: def('cl', 'cl', 'volume', '10', 'fixed', ['cl', 'zentiliter']),
  l: def('l', 'l', 'volume', '1000', 'fixed', ['l', 'liter', 'ltr']),
  tl: def('tl', 'TL', 'volume', '5', 'household', ['tl', 'teelöffel', 'teeloeffel', 'teel']),
  el: def('el', 'EL', 'volume', '15', 'household', ['el', 'esslöffel', 'essloeffel', 'essl']),
  tasse: def('tasse', 'Tasse', 'volume', '150', 'household', ['tasse', 'tassen']),
  prise: def('prise', 'Prise', 'mass', '0.5', 'household', ['prise', 'prisen']),
  stueck: def('stueck', 'Stück', 'count', '1', 'fixed', [
    'stück',
    'stueck',
    'stücke',
    'stuecke',
    'stk',
    'st',
  ]),
  bund: def('bund', 'Bund', null, null, 'food_specific', ['bund', 'bünde', 'buende']),
  dose: def('dose', 'Dose', null, null, 'food_specific', ['dose', 'dosen']),
  packung: def('packung', 'Packung', null, null, 'food_specific', [
    'packung',
    'packungen',
    'pck',
    'pkg',
    'pack',
    'päckchen',
    'paeckchen',
  ]),
  scheibe: def('scheibe', 'Scheibe', null, null, 'food_specific', ['scheibe', 'scheiben']),
  zehe: def('zehe', 'Zehe', null, null, 'food_specific', [
    'zehe',
    'zehen',
    'knoblauchzehe',
    'knoblauchzehen',
  ]),
  becher: def('becher', 'Becher', null, null, 'food_specific', ['becher']),
  glas: def('glas', 'Glas', null, null, 'food_specific', ['glas', 'gläser', 'glaeser']),
  handvoll: def('handvoll', 'Handvoll', null, null, 'food_specific', ['handvoll', 'hand voll']),
};

export function isUnitCode(value: string): value is UnitCode {
  return (UNIT_CODES as readonly string[]).includes(value);
}

/** Kleinschreibung, getrimmt, ohne abschließende Punkte, einfache Leerzeichen. */
export function normalizeUnitText(text: string): string {
  return text.trim().toLowerCase().replace(/\.+$/, '').replace(/\s+/g, ' ');
}

const ALIAS_INDEX: ReadonlyMap<string, UnitCode> = new Map(
  UNIT_CODES.flatMap((code) => UNITS[code].aliases.map((alias) => [alias, code] as const)),
);

/** Erkennt eine Einheit aus freiem Text („Esslöffel“, „EL.“, „Stk.“). Unbekannt → null, nie raten. */
export function parseUnit(text: string): UnitCode | null {
  return ALIAS_INDEX.get(normalizeUnitText(text)) ?? null;
}
