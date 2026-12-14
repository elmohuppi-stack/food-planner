import { normalizeUnitText, parseUnit, type UnitCode } from './units.js';

/**
 * Regelbasierter, deterministischer Parser für deutsche Zutatenzeilen (Plan Kap. 7.1).
 * Reine Funktion ohne Datenbank: Das Frontend kann sie für eine Live-Vorschau nutzen,
 * die API verwendet sie vor der Zuordnung zu Lebensmitteln.
 *
 * Er rät nie: Was nicht erkannt wird, bleibt im Namen, und der Nutzer korrigiert im Editor.
 */

export interface ParsedIngredient {
  /** 'heading' = Zwischenüberschrift („Für die Soße:“), 'empty' = leere Zeile */
  kind: 'ingredient' | 'heading' | 'empty';
  /** Originaltext (bei Bereichen bleibt der Bereich hier sichtbar) */
  raw: string;
  /** null bei „etwas“, „nach Geschmack“ usw.: weder Kosten noch Nährwerte, aber kein Fehler */
  amount: number | null;
  /** bei „2-3 Zwiebeln“ → [2, 3]; amount ist dann der Mittelwert */
  amountRange: [number, number] | null;
  unit: UnitCode | null;
  /** true, wenn keine Einheit dastand und „Stück“ angenommen wurde („2 Zwiebeln“) */
  unitInferred: boolean;
  name: string;
  /** Zusätze nach Komma oder in Klammern („gewürfelt“, „400 g“) */
  preparation: string | null;
  optional: boolean;
  /** „ca.“ vor der Menge */
  approximate: boolean;
  /** bei „Salz und Pfeffer“ ohne Menge: die einzelnen Zutaten */
  parts: string[];
  warnings: Array<'NO_NAME'>;
}

const FRACTIONS: Record<string, string> = {
  '½': '1/2',
  '¼': '1/4',
  '¾': '3/4',
  '⅓': '1/3',
  '⅔': '2/3',
  '⅕': '1/5',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};
const FRACTION_CHARS = Object.keys(FRACTIONS).join('');

const WORD_NUMBERS: Array<[RegExp, number]> = [
  [/^(?:ein|eine|einen) halbe[rsn]?\b/i, 0.5],
  [/^(?:anderthalb|eineinhalb)\b/i, 1.5],
  [/^(?:ein|eine|einen|einem|einer)\b/i, 1],
  [/^zwei\b/i, 2],
  [/^drei\b/i, 3],
  [/^vier\b/i, 4],
  [/^fünf\b/i, 5],
  [/^sechs\b/i, 6],
  [/^sieben\b/i, 7],
  [/^acht\b/i, 8],
  [/^neun\b/i, 9],
  [/^zehn\b/i, 10],
  [/^zwölf\b/i, 12],
];

/** Mengenlose Angaben am Zeilenanfang */
const VAGUE_START =
  /^(?:etwas|ein bisschen|ein wenig|wenig|ein paar|einige|mehrere|nach geschmack|nach belieben)\b[\s:]*/i;

const QTY = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?`;
const QUANTITY_RE = new RegExp(
  String.raw`^(?:(ca\.?|circa|etwa|ungefähr)\s+)?(${QTY})(?:(?:\s*-\s*|\s+bis\s+|\s+oder\s+)(${QTY}))?`,
  'i',
);

/** Zusätzliche Schreibweisen, die der Einheitenkatalog bewusst nicht kennt */
const EXTRA_UNITS: Record<string, { unit: UnitCode; factor?: number }> = {
  msp: { unit: 'prise' },
  messerspitze: { unit: 'prise' },
  messerspitzen: { unit: 'prise' },
  pfund: { unit: 'g', factor: 500 },
  pfd: { unit: 'g', factor: 500 },
};

/** Einheiten, die zugleich ein Lebensmittel nennen („Knoblauchzehe“) */
const IMPLIED_NAME: Record<string, string> = {
  knoblauchzehe: 'Knoblauch',
  knoblauchzehen: 'Knoblauch',
};

/** Zähl-Wörter ohne eigene Einheit: als Stück gerechnet, das Wort bleibt als Zusatz erhalten */
const COUNT_WORDS = new Set([
  'stange',
  'stangen',
  'zweig',
  'zweige',
  'stängel',
  'blatt',
  'blätter',
  'kopf',
  'köpfe',
  'knolle',
  'knollen',
  'würfel',
  'rispe',
  'rispen',
  'kolben',
]);
/** Ungefähre Mengen: keine rechenbare Menge */
const VAGUE_UNIT_WORDS = new Set(['schuss', 'spritzer', 'schluck']);

const UNIT_MODIFIER =
  /^(?:gestr|gestrichene[rsn]?|geh|gehäufte[rsn]?|gehaeufte[rsn]?|volle[rsn]?|leicht)\.?$/i;
const SIZE_ADJECTIVE = /^(?:klein|groß|gross|mittelgroß|mittelgross)(?:e|er|es|en|em)?$/i;

const OPTIONAL_RE = /(?:^|[\s,(])(?:optional|evtl\.?|eventuell|wahlweise|nach wunsch)(?=$|[\s,)])/i;
const AT_WILL_RE = /\s*,?\s*\b(nach geschmack|nach belieben|nach bedarf)\b\s*$/i;
const USE_RE =
  /\s*,?\s*\b(zum (?:bestreuen|garnieren|servieren|braten|backen|bestreichen|einfetten|anbraten|abschmecken|würzen|dekorieren|panieren|frittieren|beträufeln|verfeinern|binden|bestäuben|ausrollen|fetten))\b\s*$/i;

const PREP_WORDS = new Set([
  'fein',
  'grob',
  'frisch',
  'gemahlen',
  'kalt',
  'weich',
  'warm',
  'flüssig',
  'zimmerwarm',
  'extra',
  'nativ',
  'gehackt',
  'gewürfelt',
  'geschält',
]);

const TRAILING_PREP_RE = new RegExp(
  String.raw`\s+((?:(?:sehr |ganz )?(?:fein|grob|klein)\s+|in (?:kleine|dünne|feine|grobe|dicke)\s+)?(?:gehackt|gewürfelt|geschält|geraspelt|gerieben|geschnitten|gewaschen|gekocht|gepresst|zerdrückt|gehobelt|gemahlen|gesiebt|geröstet|geschmolzen|gekühlt|abgetropft|entkernt|gezupft|geputzt|halbiert|geviertelt|zimmerwarm|lauwarm|in (?:Scheiben|Würfeln?|Streifen|Ringe[n]?|Stücke[n]?)))$`,
  'i',
);

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** „1 1/2“, „1/2“, „1,5“, „1.5“, „1.000“, „1.000,5“ → Zahl */
function parseNumber(text: string): number {
  const t = text.trim();
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(t);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t))
    return Number(t.replace(/\./g, '').replace(',', '.'));
  return Number(t.replace(',', '.'));
}

/** geschütztes Leerzeichen, schmales Leerzeichen und Verwandte (per Code, damit Formatierer sie nicht umschreiben) */
const SPACE_LIKE = new RegExp(
  `[${[160, 8201, 8239].map((c) => String.fromCharCode(c)).join('')}]`,
  'g',
);

function normalizeLine(line: string): string {
  let s = line.normalize('NFC').replace(SPACE_LIKE, ' ');
  s = s.replace(new RegExp(`(\\d)([${FRACTION_CHARS}])`, 'g'), '$1 $2');
  s = s.replace(new RegExp(`[${FRACTION_CHARS}]`, 'g'), (c) => FRACTIONS[c] ?? c);
  s = s.replace(/[–—]/g, '-');
  s = s.replace(/^[\s•*·▪◦✓☐□-]+(?=\S)/u, '');
  return s.replace(/\s+/g, ' ').trim();
}

const cleanWord = (w: string) => w.replace(/[,;:]+$/, '');

function empty(raw: string, kind: ParsedIngredient['kind']): ParsedIngredient {
  return {
    kind,
    raw,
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
  };
}

export function parseIngredientLine(line: string): ParsedIngredient {
  const raw = line;
  let s = normalizeLine(line);
  if (s === '') return empty(raw, 'empty');

  // Zwischenüberschriften: „Für die Soße:“ oder „Für den Teig“
  if (
    !/\d/.test(s) &&
    s.length <= 60 &&
    (/:$/.test(s) || (/^für\s/i.test(s) && !s.includes(',')))
  ) {
    return { ...empty(raw, 'heading'), name: s.replace(/:$/, '').trim() };
  }

  const result = empty(raw, 'ingredient');
  const prep: string[] = [];

  // Klammern → Zusatz
  s = s
    .replace(/\(([^)]*)\)/g, (_m, inner: string) => {
      const t = inner.trim();
      if (/^(optional|evtl\.?|eventuell|wahlweise)$/i.test(t)) result.optional = true;
      else if (t) prep.push(t);
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  if (OPTIONAL_RE.test(s)) {
    result.optional = true;
    s = s
      .replace(new RegExp(OPTIONAL_RE.source, 'gi'), ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,]+|[\s,]+$/g, '');
  }

  // Menge
  const q = QUANTITY_RE.exec(s);
  let rest = s;
  if (q) {
    const a = parseNumber(q[2]!);
    if (q[3]) {
      const b = parseNumber(q[3]);
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      result.amountRange = [round3(lo), round3(hi)];
      result.amount = round3((lo + hi) / 2);
    } else {
      result.amount = round3(a);
    }
    result.approximate = q[1] !== undefined;
    rest = s.slice(q[0].length).trim();
  } else {
    // „ein paar“ und „ein wenig“ vor „ein“ prüfen: mengenlos, nicht 1
    const vague = VAGUE_START.exec(s);
    if (vague) {
      rest = s.slice(vague[0].length).trim();
    } else {
      const word = WORD_NUMBERS.find(([re]) => re.test(s));
      if (word) {
        result.amount = word[1];
        rest = s.replace(word[0], '').trim();
      }
    }
  }

  // Einheit (nur wenn eine Menge davorsteht)
  if (result.amount !== null) {
    let tokens = rest.split(' ').filter(Boolean);
    let modifier: string | null = null;
    if (tokens.length >= 2 && UNIT_MODIFIER.test(cleanWord(tokens[0]!))) {
      const next = cleanWord(tokens[1]!).toLowerCase();
      if (parseUnit(next) || EXTRA_UNITS[normalizeUnitText(next)]) {
        modifier = tokens[0]!.replace(/\.$/, '');
        tokens = tokens.slice(1);
      }
    }
    const first = cleanWord(tokens[0] ?? '');
    const firstNorm = normalizeUnitText(first);
    const two = tokens[1] ? normalizeUnitText(cleanWord(`${tokens[0]} ${tokens[1]}`)) : null;
    const twoUnit = two ? parseUnit(two) : null;
    const extra = EXTRA_UNITS[firstNorm];

    if (twoUnit) {
      result.unit = twoUnit;
      tokens = tokens.slice(2);
    } else if (extra) {
      result.unit = extra.unit;
      if (extra.factor) {
        result.amount = round3(result.amount * extra.factor);
        if (result.amountRange) {
          result.amountRange = [
            round3(result.amountRange[0] * extra.factor),
            round3(result.amountRange[1] * extra.factor),
          ];
        }
      }
      tokens = tokens.slice(1);
    } else if (parseUnit(first)) {
      result.unit = parseUnit(first);
      const implied = IMPLIED_NAME[firstNorm];
      tokens = implied ? [implied, ...tokens.slice(1)] : tokens.slice(1);
    } else if (VAGUE_UNIT_WORDS.has(firstNorm)) {
      prep.push(`${formatForNote(result.amount)} ${first}`);
      result.amount = null;
      result.amountRange = null;
      tokens = tokens.slice(1);
    } else if (COUNT_WORDS.has(firstNorm)) {
      prep.push(first);
      result.unit = 'stueck';
      tokens = tokens.slice(1);
    } else {
      result.unit = 'stueck';
      result.unitInferred = true;
    }
    if (modifier) prep.push(modifier);
    rest = tokens.join(' ');
    rest = rest.replace(/^(?:von|vom|an|aus)\s+/i, '');
  }

  // Größenangabe vor dem Namen: „1 große Zwiebel“ → Zwiebel, Zusatz „große“
  const lead = rest.split(' ');
  if (lead.length >= 2 && SIZE_ADJECTIVE.test(lead[0]!)) {
    prep.push(lead[0]!);
    rest = lead.slice(1).join(' ');
  }

  // „nach Geschmack“, „zum Garnieren“ am Ende
  const will = AT_WILL_RE.exec(rest);
  if (will) rest = rest.slice(0, will.index);
  const use = USE_RE.exec(rest);
  if (use) {
    prep.push(use[1]!);
    rest = rest.slice(0, use.index);
  }
  rest = rest.trim();

  // Zusatz nach dem ersten Komma
  let name = rest;
  const comma = rest.indexOf(',');
  if (comma >= 0) {
    name = rest.slice(0, comma).trim();
    const tail = rest.slice(comma + 1).trim();
    if (tail) prep.unshift(tail);
  }

  // „Salz und Pfeffer“, „Salz, Pfeffer“: mehrere Zutaten ohne Menge
  if (result.amount === null && rest !== '') {
    const pieces = rest.split(/\s*,\s*|\s+und\s+/i).filter(Boolean);
    const byAnd = /\s+und\s+/i.test(rest);
    const looksLikeList =
      pieces.length > 1 &&
      pieces.every((p) => p.split(' ').length <= 3) &&
      !pieces.some((p) => PREP_WORDS.has(p.toLowerCase())) &&
      (byAnd || pieces.every((p) => !p.includes(' ')));
    if (looksLikeList) {
      result.parts = pieces;
      name = pieces.join(' und ');
      prep.length = 0;
    }
  }

  // Zusatz ohne Komma am Ende: „Dosentomaten gehackt“
  const tail = TRAILING_PREP_RE.exec(name);
  if (tail && result.parts.length === 0) {
    prep.unshift(tail[1]!);
    name = name.slice(0, tail.index).trim();
  }

  name = name
    .replace(/^[\s,.:;-]+|[\s,;:]+$/g, '')
    .replace(/\.$/, '')
    .trim();
  result.name = name;
  result.preparation = prep.length > 0 ? prep.join(', ') : null;
  if (name === '') result.warnings.push('NO_NAME');
  return result;
}

function formatForNote(n: number): string {
  return String(n).replace('.', ',');
}
