import { UNITS, type UnitCode } from '@myfood/shared';
import { inputNumber, parseNumber } from './format';
import type { Candidate, ParsedLine } from './api/types';

/** Eine Zutatenzeile im Editor. Mengen bleiben Text, damit „1,5“ beim Tippen nicht umspringt. */
export interface IngredientRow {
  key: number;
  rawText: string;
  /** true, sobald der Nutzer Menge, Einheit oder Name geändert hat: dann wird rawText neu gebildet */
  dirty: boolean;
  groupLabel: string | null;
  amount: string;
  unit: UnitCode | '';
  name: string;
  preparation: string;
  optional: boolean;
  foodId: string | null;
  foodName: string | null;
  candidates: Candidate[];
  /** true, wenn der Nutzer die Zuordnung selbst bestätigt hat (nicht nur automatisch) */
  confirmed: boolean;
}

export type MatchStatus = 'sure' | 'check' | 'unknown' | 'none';

let counter = 0;
export const nextKey = () => ++counter;

export function emptyRow(): IngredientRow {
  return {
    key: nextKey(),
    rawText: '',
    dirty: true,
    groupLabel: null,
    amount: '',
    unit: '',
    name: '',
    preparation: '',
    optional: false,
    foodId: null,
    foodName: null,
    candidates: [],
    confirmed: false,
  };
}

/**
 * Status der Zuordnung: grün = sicher (bestätigt oder eindeutig erkannt),
 * gelb = Vorschläge vorhanden, bitte prüfen, rot = unbekannt, none = Zeile ohne Name.
 */
export function matchStatus(row: IngredientRow): MatchStatus {
  if (!row.name.trim()) return 'none';
  if (row.foodId) return 'sure';
  return row.candidates.length > 0 ? 'check' : 'unknown';
}

/** Setzt den Text der Zeile aus den Feldern zusammen: „250 g Magerquark, kalt“. */
export function composeRawText(
  row: Pick<IngredientRow, 'amount' | 'unit' | 'name' | 'preparation'>,
): string {
  const parts: string[] = [];
  const amount = row.amount.trim();
  if (amount) parts.push(amount);
  if (amount && row.unit) parts.push(UNITS[row.unit].label);
  if (row.name.trim()) parts.push(row.name.trim());
  const text = parts.join(' ');
  return row.preparation.trim() ? `${text}, ${row.preparation.trim()}` : text;
}

/**
 * Wandelt die Antwort des Parsers in Editor-Zeilen. Überschriften („Für die Soße:“) werden
 * zur Gruppe der folgenden Zeilen, leere Zeilen entfallen.
 */
export function rowsFromParsed(lines: ParsedLine[]): IngredientRow[] {
  const rows: IngredientRow[] = [];
  let group: string | null = null;
  for (const l of lines) {
    if (l.kind === 'empty') continue;
    if (l.kind === 'heading') {
      group = l.name.replace(/:\s*$/, '').trim() || null;
      continue;
    }
    const selected = l.candidates.find((c) => c.foodId === l.selectedFoodId) ?? null;
    rows.push({
      key: nextKey(),
      rawText: l.raw,
      dirty: false,
      groupLabel: group,
      amount: l.amount === null ? '' : inputNumber(l.amount),
      unit: l.unit ?? '',
      name: l.name,
      preparation: l.preparation ?? '',
      optional: l.optional,
      foodId: selected?.foodId ?? null,
      foodName: selected?.name ?? null,
      candidates: l.candidates,
      confirmed: false,
    });
  }
  return rows;
}

export interface IngredientPayload {
  rawText: string;
  groupLabel: string | null;
  foodId: string | null;
  amount: number | null;
  unit: UnitCode | null;
  preparation: string | null;
  optional: boolean;
}

/** Ungültige Mengen werden gemeldet statt verschluckt (Rückgabe: Fehlertext je Zeile). */
export function toPayload(row: IngredientRow): { payload: IngredientPayload } | { error: string } {
  const amountText = row.amount.trim();
  let amount: number | null = null;
  if (amountText) {
    amount = parseNumber(amountText);
    if (amount === null || amount < 0) return { error: `Ungültige Menge „${amountText}“.` };
  }
  const rawText = (row.dirty ? composeRawText(row) : row.rawText).trim() || row.name.trim();
  if (!rawText) return { error: 'Die Zeile ist leer.' };
  return {
    payload: {
      rawText,
      groupLabel: row.groupLabel,
      foodId: row.foodId,
      amount,
      unit: amount === null ? null : row.unit || null,
      preparation: row.preparation.trim() || null,
      optional: row.optional,
    },
  };
}
