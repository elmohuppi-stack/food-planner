import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client.js';

export interface FoodCandidate {
  foodId: string;
  name: string;
  baseUnit: 'g' | 'ml';
  /** 0 bis 1 */
  score: number;
  /** gesetzt, wenn der Treffer über einen Alias entstand */
  matchedAlias: string | null;
}

/** Ab diesem Score und mit klarem Abstand zum Zweiten wird automatisch vorausgewählt (Plan 7.2). */
export const AUTO_SELECT_SCORE = 0.6;
export const AUTO_SELECT_GAP = 0.1;
const MIN_CANDIDATE_SCORE = 0.25;
const MAX_CANDIDATES = 5;

/** Ähnlichkeit von Suchtext und Ziel: exakt = 1, sonst Trigramm-Ähnlichkeit, auch als Teilwort. */
const scoreOf = (col: string): SQL =>
  sql`(case when lower(q.term) = lower(${sql.raw(col)}) then 1.0::float8 else greatest(
    similarity(lower(q.term), lower(${sql.raw(col)}))::float8,
    0.9 * word_similarity(lower(q.term), lower(${sql.raw(col)}))::float8,
    0.8 * word_similarity(lower(${sql.raw(col)}), lower(q.term))::float8) end)`;

/**
 * Kandidaten je Suchtext aus Lebensmittelnamen und Aliasen (eigene und globale Lebensmittel,
 * Aliase des Haushalts). Je Lebensmittel zählt der beste Treffer, höchstens fünf, beste zuerst.
 */
export async function findCandidates(
  db: Db,
  householdId: string,
  terms: string[],
): Promise<Map<string, FoodCandidate[]>> {
  const unique = [...new Set(terms.filter((t) => t.trim() !== ''))];
  const result = new Map<string, FoodCandidate[]>(unique.map((t) => [t, []]));
  if (unique.length === 0) return result;

  const rows = await db.execute<{
    idx: number;
    id: string;
    name: string;
    base_unit: 'g' | 'ml';
    alias: string | null;
    score: number;
  }>(sql`
    select q.idx::int as idx, m.id, m.name, m.base_unit, m.alias, m.score
    from jsonb_array_elements_text(${JSON.stringify(unique)}::jsonb) with ordinality as q(term, idx)
    cross join lateral (
      select id, name, base_unit, alias, score from (
        select distinct on (id) id, name, base_unit, alias, score from (
          select f.id, f.name, f.base_unit, null::text as alias, ${scoreOf('f.name')} as score
          from foods f
          where f.household_id is null or f.household_id = ${householdId}
          union all
          select f.id, f.name, f.base_unit, a.alias, ${scoreOf('a.alias')} as score
          from food_aliases a join foods f on f.id = a.food_id
          where (f.household_id is null or f.household_id = ${householdId})
            and (a.household_id is null or a.household_id = ${householdId})
        ) u
        where score >= ${MIN_CANDIDATE_SCORE}
        order by id, score desc
      ) d
      order by score desc, name asc
      limit ${MAX_CANDIDATES}
    ) m
    order by q.idx, m.score desc, m.name asc
  `);

  for (const r of rows) {
    const term = unique[r.idx - 1]!;
    result.get(term)!.push({
      foodId: r.id,
      name: r.name,
      baseUnit: r.base_unit,
      score: Math.round(Number(r.score) * 1000) / 1000,
      matchedAlias: r.alias,
    });
  }
  return result;
}

/** Wählt automatisch vor, wenn der beste Treffer gut genug und klar vorn ist. */
export function autoSelect(candidates: FoodCandidate[]): string | null {
  const [best, second] = candidates;
  if (!best || best.score < AUTO_SELECT_SCORE) return null;
  // Ein exakter Name oder Alias gewinnt, solange kein zweiter ebenso exakt passt
  if (best.score >= 1) return second && second.score >= 1 ? null : best.foodId;
  // kleine Toleranz, damit 1,0 − 0,9 nicht an Gleitkommafehlern scheitert
  if (second && best.score - second.score < AUTO_SELECT_GAP - 1e-9) return null;
  return best.foodId;
}
