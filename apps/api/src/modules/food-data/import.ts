import { NUTRIENT_CODES, type NutrientCode } from '@myfood/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import {
  foodAliases,
  foodCategories,
  foodNutrients,
  foods,
  foodUnitConversions,
  nutritionSources,
} from '../../db/schema/index.js';
import { STARTER_FOODS } from './starter-foods.js';

export const STARTER_SOURCE = 'starter';

function parseDecimalDe(raw: string): number | null {
  const t = raw.replace(/\s/g, '').replace(/^[<≈~]/, '');
  // deutsches Format: Punkt als Tausender, Komma als Dezimaltrenner
  const n = /,/.test(t) ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? n : null;
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
}

async function sourceId(db: Db, code: string): Promise<string> {
  const [row] = await db
    .select({ id: nutritionSources.id })
    .from(nutritionSources)
    .where(eq(nutritionSources.code, code));
  if (!row) throw new Error(`Nährwertquelle „${code}“ fehlt. Zuerst pnpm db:migrate ausführen.`);
  return row.id;
}

/**
 * Legt die Startliste als globale Lebensmittel an. Idempotent: bestehende globale Lebensmittel
 * gleichen Namens werden nicht verändert, nur Fehlendes ergänzt. Eigene Werte bleiben unberührt.
 */
export async function importStarterFoods(db: Db): Promise<ImportResult> {
  const src = await sourceId(db, STARTER_SOURCE);
  const cats = new Map(
    (
      await db.select({ id: foodCategories.id, name: foodCategories.name }).from(foodCategories)
    ).map((c) => [c.name, c.id]),
  );
  const existing = new Map(
    (
      await db
        .select({ id: foods.id, name: foods.name })
        .from(foods)
        .where(
          and(
            isNull(foods.householdId),
            inArray(
              foods.name,
              STARTER_FOODS.map((f) => f.name),
            ),
          ),
        )
    ).map((f) => [f.name, f.id]),
  );
  const result: ImportResult = { created: 0, updated: 0, skipped: 0 };

  await db.transaction(async (tx) => {
    for (const f of STARTER_FOODS) {
      if (existing.has(f.name)) {
        result.skipped++;
        continue;
      }
      const [created] = await tx
        .insert(foods)
        .values({
          householdId: null,
          name: f.name,
          categoryId: cats.get(f.category) ?? null,
          baseUnit: f.base,
          densityGPerMl: f.density?.toString() ?? null,
          dietFlags: f.diet,
          isBasic: true,
        })
        .returning({ id: foods.id });
      const foodId = created?.id;
      if (!foodId) continue;
      await tx.insert(foodNutrients).values(
        (
          ['energy_kcal', 'protein', 'carbs', 'fat', 'sat_fat', 'fiber', 'sugar', 'salt'] as const
        ).map((code, i) => ({
          foodId,
          nutrientCode: code,
          per100: String(f.n[i]),
          sourceId: src,
        })),
      );
      if (f.aliases?.length) {
        await tx
          .insert(foodAliases)
          .values(f.aliases.map((alias) => ({ foodId, householdId: null, alias })))
          .onConflictDoNothing();
      }
      const units = Object.entries(f.units ?? {});
      if (units.length) {
        await tx
          .insert(foodUnitConversions)
          .values(
            units.map(([unit, amount]) => ({
              foodId,
              unit,
              baseAmount: String(amount),
              source: STARTER_SOURCE,
            })),
          )
          .onConflictDoNothing();
      }
      result.created++;
    }
  });
  return result;
}

// ------------------------------------------------------------------ BLS (eigene Datei)

export interface BlsRow {
  code: string;
  name: string;
  nutrients: Partial<Record<NutrientCode, number>>;
}

/** Spaltenzuordnung: Kopfzeile der Datei → interner Nährwert. Anpassbar über --map. */
export const DEFAULT_BLS_COLUMNS: Record<string, NutrientCode> = {
  ENERC: 'energy_kcal',
  PROT625: 'protein',
  CHO: 'carbs',
  FAT: 'fat',
  FASAT: 'sat_fat',
  FIBT: 'fiber',
  SUGAR: 'sugar',
  NACL: 'salt',
};

/** Einfacher CSV/TSV-Leser (Trennzeichen ; , oder Tab, Anführungszeichen, Dezimalkomma). */
export function parseBlsText(
  text: string,
  columns: Record<string, NutrientCode> = DEFAULT_BLS_COLUMNS,
): { rows: BlsRow[]; ignored: number } {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  if (lines.length < 2) throw new Error('Die Datei enthält keine Datenzeilen.');
  const sep = [';', '\t', ','].reduce((best, s) =>
    lines[0]!.split(s).length > lines[0]!.split(best).length ? s : best,
  );
  const split = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (ch === sep && !quoted) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const header = split(lines[0]!);
  const codeIdx = header.findIndex((h) => /^(sbls|code|bls[-_ ]?code)$/i.test(h));
  const nameIdx = header.findIndex(
    (h) => /^(st|name|bezeichnung|steuer.*|lebensmittel)$/i.test(h) || /^st$/i.test(h),
  );
  const textIdx = header.findIndex((h) => /^(name_?d|bezeichnung|name)$/i.test(h));
  const nameCol = textIdx >= 0 ? textIdx : nameIdx;
  if (codeIdx < 0 || nameCol < 0) {
    throw new Error('Spalten für Code (z. B. SBLS) und Name (z. B. name_d) nicht gefunden.');
  }
  const nutrientCols = header
    .map((h, i) => [i, columns[h.toUpperCase()]] as const)
    .filter((x): x is readonly [number, NutrientCode] => x[1] !== undefined);
  if (nutrientCols.length === 0) throw new Error('Keine bekannten Nährwertspalten gefunden.');

  const rows: BlsRow[] = [];
  let ignored = 0;
  for (const line of lines.slice(1)) {
    const cells = split(line);
    const code = cells[codeIdx];
    const name = cells[nameCol];
    if (!code || !name) {
      ignored++;
      continue;
    }
    const nutrients: BlsRow['nutrients'] = {};
    for (const [i, key] of nutrientCols) {
      const raw = cells[i];
      if (raw === undefined || raw === '') continue; // leer = unbekannt, nie 0
      const v = parseDecimalDe(raw);
      if (v !== null && v >= 0) nutrients[key] = v;
    }
    rows.push({ code, name, nutrients });
  }
  return { rows, ignored };
}

/** Basis-Lebensmittel: BLS-Codes für Rohware beginnen mit Gruppenbuchstabe und enden auf 000 oder 00. */
export function looksBasic(code: string, name: string): boolean {
  if (
    /(gekocht|gebraten|gegart|gebacken|frittiert|konserve|fertig|gesalzen|geräuchert)/i.test(name)
  ) {
    return false;
  }
  return /\d{6}$/.test(code) ? /0{1,2}$/.test(code) : true;
}

/** Idempotenter Upsert per bls_code. Nur Quelle bls_4_0 wird aktualisiert. */
export async function importBlsRows(db: Db, rows: BlsRow[]): Promise<ImportResult> {
  const src = await sourceId(db, 'bls_4_0');
  const result: ImportResult = { created: 0, updated: 0, skipped: 0 };
  const known = new Set<string>(NUTRIENT_CODES);
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const [found] = await tx
        .select({ id: foods.id })
        .from(foods)
        .where(eq(foods.blsCode, r.code));
      let id = found?.id;
      if (id) {
        result.updated++;
      } else {
        const [created] = await tx
          .insert(foods)
          .values({
            householdId: null,
            name: r.name,
            baseUnit: 'g',
            blsCode: r.code,
            isBasic: looksBasic(r.code, r.name),
          })
          .returning({ id: foods.id });
        id = created?.id;
        result.created++;
      }
      if (!id) continue;
      const foodId = id;
      for (const [code, value] of Object.entries(r.nutrients)) {
        if (!known.has(code)) continue;
        await tx
          .insert(foodNutrients)
          .values({ foodId, nutrientCode: code, per100: String(value), sourceId: src })
          .onConflictDoUpdate({
            target: [
              foodNutrients.foodId,
              foodNutrients.productId,
              foodNutrients.nutrientCode,
              foodNutrients.sourceId,
            ],
            set: { per100: String(value), retrievedAt: new Date() },
          });
      }
    }
  });
  return result;
}
