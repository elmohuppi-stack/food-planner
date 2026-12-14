import {
  learnAliasBodySchema,
  parseIngredientLine,
  parseIngredientsBodySchema,
} from '@myfood/shared';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.js';
import { foods } from '../../db/schema/index.js';
import { forbidden, notFound } from '../../errors.js';
import { parse } from '../../plugins/validate.js';
import { addAlias } from '../foods/aliases.js';
import { autoSelect, findCandidates } from './matching.js';

export function registerIngredients(app: FastifyInstance, { db }: { db: Db }) {
  const hid = (req: FastifyRequest) => req.auth!.household.id;

  // Zerlegt Zeilen und schlägt Lebensmittel vor. Speichert nichts.
  app.post('/api/v1/ingredients/parse', async (req) => {
    const { lines } = parse(parseIngredientsBodySchema, req.body);
    const parsed = lines.map((line, index) => ({ index, ...parseIngredientLine(line) }));
    const candidates = await findCandidates(
      db,
      hid(req),
      parsed.filter((p) => p.kind === 'ingredient' && p.parts.length === 0).map((p) => p.name),
    );
    return {
      lines: parsed.map((p) => {
        const list = p.kind === 'ingredient' ? (candidates.get(p.name) ?? []) : [];
        return { ...p, candidates: list, selectedFoodId: autoSelect(list) };
      }),
    };
  });

  // Der Nutzer hat eine Zuordnung bestätigt: weicht der Text vom Namen ab, wird er Alias (lernt mit).
  app.post('/api/v1/ingredients/learn', async (req) => {
    if (req.auth!.user.role === 'viewer') throw forbidden('Betrachter dürfen nichts ändern.');
    const { term, foodId } = parse(learnAliasBodySchema, req.body);
    const [food] = await db
      .select({ id: foods.id, name: foods.name })
      .from(foods)
      .where(
        and(eq(foods.id, foodId), or(isNull(foods.householdId), eq(foods.householdId, hid(req)))),
      );
    if (!food) throw notFound('Lebensmittel');
    const { created, alias } = await addAlias(db, hid(req), food, term);
    return { created, alias };
  });
}
