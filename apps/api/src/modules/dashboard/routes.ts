import { COST_STRATEGIES, type CostStrategy } from '@myfood/shared';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { recipeMetrics, recipes } from '../../db/schema/index.js';
import { parse } from '../../plugins/validate.js';
import { ensureFreshMetrics } from '../metrics/compute.js';

const REQUIRED = ['energy_kcal', 'protein', 'carbs', 'fat'];
const querySchema = z.object({ strategy: z.enum(COST_STRATEGIES).optional() });

interface Issue {
  type?: string;
  ingredientId?: string;
  nutrient?: string;
  blocking?: boolean;
}

/** Warum ein Rezept unvollständig ist: wenige verständliche Gründe, gezählt in betroffenen Zutaten. */
export function reasonsOf(issues: unknown): { code: string; count: number }[] {
  const affected = new Map<string, Set<string>>();
  const add = (code: string, ingredientId: string | undefined, n: number) => {
    const set = affected.get(code) ?? new Set<string>();
    set.add(ingredientId ?? `#${n}`);
    affected.set(code, set);
  };
  (Array.isArray(issues) ? (issues as Issue[]) : []).forEach((i, n) => {
    if (!i.blocking) return;
    if (i.type === 'PRICE_MISSING') add('PRICE_MISSING', i.ingredientId, n);
    else if (i.type === 'NUTRIENT_MISSING') {
      if (!i.nutrient || REQUIRED.includes(i.nutrient)) add('NUTRIENT_MISSING', i.ingredientId, n);
    } else if (i.type === 'UNASSIGNED_FOOD') add('UNASSIGNED_FOOD', i.ingredientId, n);
    else if (i.type === 'MISSING_UNIT' || i.type === 'UNCONVERTIBLE') {
      add('UNCONVERTIBLE', i.ingredientId, n);
    } else if (i.type === 'INVALID_AMOUNT') add('INVALID_AMOUNT', i.ingredientId, n);
  });
  return [...affected].map(([code, set]) => ({ code, count: set.size }));
}

export function registerDashboard(app: FastifyInstance, { db }: { db: Db }) {
  const hid = (req: FastifyRequest) => req.auth!.household.id;

  app.get('/api/v1/dashboard', async (req) => {
    const q = parse(querySchema, req.query);
    const strategy: CostStrategy =
      q.strategy ?? (req.auth!.household.defaultCostStrategy as CostStrategy);
    await ensureFreshMetrics(db, hid(req));

    const m = recipeMetrics;
    const base = [
      eq(recipes.householdId, hid(req)),
      isNull(recipes.archivedAt),
      eq(m.costStrategy, strategy),
    ];
    const rows = await db
      .select({
        id: recipes.id,
        name: recipes.name,
        servings: recipes.servings,
        lastCookedOn: recipes.lastCookedOn,
        costPerServing: m.costPerServingCents,
        costComplete: m.costComplete,
        kcal: m.kcalPerServing,
        protein: m.proteinPerServing,
        requiredComplete: m.requiredNutritionComplete,
        proteinPerEuro: m.proteinPerEuro,
        issues: m.issues,
      })
      .from(recipes)
      .innerJoin(m, eq(m.recipeId, recipes.id))
      .where(and(...base));

    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(recipes)
      .where(and(eq(recipes.householdId, hid(req)), isNull(recipes.archivedAt)));

    const withCost = rows.filter((r) => r.costComplete && r.costPerServing !== null);
    const withProtein = rows.filter((r) => r.requiredComplete && r.protein !== null);
    const avg = (values: number[]) =>
      values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;

    const item = (r: (typeof rows)[number]) => ({
      id: r.id,
      name: r.name,
      costPerServingCents: r.costPerServing,
      kcal: r.kcal === null ? null : Number(r.kcal),
      protein: r.protein === null ? null : Number(r.protein),
      proteinPerEuro: r.proteinPerEuro === null ? null : Number(r.proteinPerEuro),
      lastCookedOn: r.lastCookedOn,
    });

    const incomplete = rows
      .filter((r) => !r.costComplete || !r.requiredComplete)
      .map((r) => ({ id: r.id, name: r.name, reasons: reasonsOf(r.issues) }))
      .sort((a, b) => b.reasons.length - a.reasons.length || a.name.localeCompare(b.name, 'de'));

    const recent = await db
      .select({ id: recipes.id, name: recipes.name, lastCookedOn: recipes.lastCookedOn })
      .from(recipes)
      .where(
        and(
          eq(recipes.householdId, hid(req)),
          isNull(recipes.archivedAt),
          isNotNull(recipes.lastCookedOn),
        ),
      )
      .orderBy(desc(recipes.lastCookedOn), asc(recipes.name))
      .limit(5);

    return {
      strategy,
      recipeCount: total,
      completeCount: rows.length - incomplete.length,
      averageCostPerServingCents: avg(withCost.map((r) => Number(r.costPerServing))),
      averageProteinPerServing: avg(withProtein.map((r) => Number(r.protein))),
      cheapest: [...withCost]
        .sort((a, b) => Number(a.costPerServing) - Number(b.costPerServing))
        .slice(0, 5)
        .map(item),
      highestProtein: [...withProtein]
        .sort((a, b) => Number(b.protein) - Number(a.protein))
        .slice(0, 5)
        .map(item),
      incomplete: incomplete.slice(0, 10),
      incompleteCount: incomplete.length,
      recentlyCooked: recent,
    };
  });
}
