import { formatEuroFromCents, formatNumber, formatQuantity } from '@myfood/calc';

/** Euro aus Cent (String oder Zahl). Unbekannt → „–“, unvollständig → „≥ 1,29 €“. */
export function euro(cents: string | number | null | undefined, complete = true): string {
  if (cents === null || cents === undefined) return '–';
  return `${complete ? '' : '≥ '}${formatEuroFromCents(cents)}`;
}

/** Zahl mit höchstens `places` Nachkommastellen; unbekannt → „–“. */
export function qty(value: string | number | null | undefined, places = 1): string {
  if (value === null || value === undefined) return '–';
  return formatQuantity(value, places);
}

/** Zahl mit fester Nachkommastellenzahl. */
export function fixed(value: string | number | null | undefined, places = 2): string {
  if (value === null || value === undefined) return '–';
  return formatNumber(value, places);
}

/** Nährwert: „520 kcal“, bei Mindestwert „≥ 520 kcal“, unbekannt „–“. */
export function withUnit(
  value: string | number | null | undefined,
  unit: string,
  complete = true,
  places = 0,
): string {
  if (value === null || value === undefined) return '–';
  return `${complete ? '' : '≥ '}${formatQuantity(value, places)} ${unit}`;
}

const dateFmt = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** „2026-12-01“ → „01.12.2026“ (ohne Zeitzonenverschiebung) */
export function date(iso: string | null | undefined): string {
  if (!iso) return '–';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return dateFmt.format(new Date(y, m - 1, d));
}

/** „45 min“, „1 Std. 15 min“ */
export function minutes(total: number | null | undefined): string {
  if (total === null || total === undefined) return '–';
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} Std.` : `${h} Std. ${m} min`;
}

/** Liest eine Zahl in deutscher oder englischer Schreibweise („1,5“, „1.5“, „1.234,5“); sonst null. */
export function parseNumber(text: string): number | null {
  let t = text.trim().replace(/\s/g, '');
  if (t === '') return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** Euro-Eingabe („1,29“) → ganze Cent; ungültig → null. */
export function eurosToCents(text: string): number | null {
  const n = parseNumber(text);
  return n === null || n < 0 ? null : Math.round(n * 100);
}

/** Zahl für ein Eingabefeld (deutsche Schreibweise, ohne Tausenderpunkt). */
export function inputNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).replace('.', ',');
}

const CODE_RE = /\b(energy_kcal|protein|carbs|fat|sat_fat|fiber|sugar|salt)\b/g;
const NAMES: Record<string, string> = {
  energy_kcal: 'Kalorien',
  protein: 'Eiweiß',
  carbs: 'Kohlenhydrate',
  fat: 'Fett',
  sat_fat: 'gesättigte Fettsäuren',
  fiber: 'Ballaststoffe',
  sugar: 'Zucker',
  salt: 'Salz',
};

/** Ersetzt technische Nährwert-Codes in Meldungen der Berechnung durch deutsche Namen. */
export function prettyIssue(message: string): string {
  return message.replace(CODE_RE, (c) => NAMES[c] ?? c);
}
