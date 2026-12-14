import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { foodAliases } from '../../db/schema/index.js';

export const normalizeAlias = (text: string) => text.trim().replace(/\s+/g, ' ');

/**
 * Legt einen Alias für den Haushalt an. `created: false`, wenn der Text schon als Name des
 * Lebensmittels oder als sichtbarer Alias existiert (Groß-/Kleinschreibung egal).
 */
export async function addAlias(
  db: Db,
  householdId: string,
  food: { id: string; name: string },
  aliasText: string,
): Promise<{ created: boolean; alias: { id: string; alias: string } | null }> {
  const alias = normalizeAlias(aliasText);
  if (food.name.toLowerCase() === alias.toLowerCase()) return { created: false, alias: null };
  const [existing] = await db
    .select({ id: foodAliases.id, alias: foodAliases.alias })
    .from(foodAliases)
    .where(
      and(
        eq(foodAliases.foodId, food.id),
        or(isNull(foodAliases.householdId), eq(foodAliases.householdId, householdId)),
        sql`lower(${foodAliases.alias}) = lower(${alias})`,
      ),
    );
  if (existing) return { created: false, alias: existing };
  const [row] = await db
    .insert(foodAliases)
    .values({ foodId: food.id, householdId, alias })
    .returning({ id: foodAliases.id, alias: foodAliases.alias });
  return { created: true, alias: row! };
}
