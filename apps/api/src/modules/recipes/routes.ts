import { dec, calculateRecipe, householdServings, type CalcIngredient } from '@myfood/calc';
import {
  calculateQuerySchema,
  compareQuerySchema,
  cookedBodySchema,
  listRecipesQuerySchema,
  previewBodySchema,
  recipeBodySchema,
  recipeDetailQuerySchema,
  type CostStrategy,
} from '@myfood/shared';
import { and, asc, count, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.js';
import {
  foods,
  householdMembers,
  recipeCategories,
  recipeCategoryLinks,
  recipeCookLog,
  recipeIngredients,
  recipeMetrics,
  recipeSteps,
  recipeTagLinks,
  recipes,
  tags,
} from '../../db/schema/index.js';
import { AppError, forbidden, notFound } from '../../errors.js';
import { parse } from '../../plugins/validate.js';
import { imageLinks } from '../uploads/routes.js';
import { loadCalcFoods, loadCalcRecipes } from '../metrics/load.js';
import {
  ensureFreshMetrics,
  recomputeRecipes,
  serializeResult,
  today,
} from '../metrics/compute.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const num = (v: string | null) => (v === null ? null : Number(v));

function writer(req: FastifyRequest) {
  if (req.auth!.user.role === 'viewer') throw forbidden('Betrachter dürfen nichts ändern.');
}

type MetricsRow = typeof recipeMetrics.$inferSelect;

/** Kennzahlen pro Standardportion. Cent als Dezimalstring, Nährwerte als Zahl. */
function toMetrics(m: MetricsRow | null | undefined) {
  if (!m) return null;
  return {
    costStrategy: m.costStrategy,
    asOf: m.asOf,
    computedAt: m.computedAt.toISOString(),
    totalCostCents: m.totalCostCents,
    costPerServingCents: m.costPerServingCents,
    costComplete: m.costComplete,
    kcal: num(m.kcalPerServing),
    protein: num(m.proteinPerServing),
    carbs: num(m.carbsPerServing),
    fat: num(m.fatPerServing),
    fiber: num(m.fiberPerServing),
    satFat: num(m.satFatPerServing),
    sugar: num(m.sugarPerServing),
    salt: num(m.saltPerServing),
    nutritionComplete: m.nutritionComplete,
    requiredNutritionComplete: m.requiredNutritionComplete,
    proteinPerEuro: num(m.proteinPerEuro),
    costPer100gProteinCents: m.costPer100gProteinCents,
    dietFlags: m.dietFlags,
    issueCount: Array.isArray(m.issues) ? m.issues.length : 0,
  };
}

export function registerRecipes(app: FastifyInstance, { db }: { db: Db }) {
  const hid = (req: FastifyRequest) => req.auth!.household.id;
  const defaultStrategy = (req: FastifyRequest) =>
    req.auth!.household.defaultCostStrategy as CostStrategy;

  async function ownRecipe(req: FastifyRequest) {
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) throw notFound('Rezept');
    const [row] = await db
      .select()
      .from(recipes)
      .where(and(eq(recipes.id, id), eq(recipes.householdId, hid(req))));
    if (!row) throw notFound('Rezept');
    return row;
  }

  // -------------------------------------------------------------- Schreiben

  async function writeRecipe(req: FastifyRequest, body: ReturnType<typeof parseBody>, id?: string) {
    const householdId = hid(req);
    const foodIds = [...new Set(body.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : [])))];
    if (foodIds.length > 0) {
      const ok = await db
        .select({ id: foods.id })
        .from(foods)
        .where(
          and(
            inArray(foods.id, foodIds),
            or(isNull(foods.householdId), eq(foods.householdId, householdId)),
          ),
        );
      if (ok.length !== foodIds.length) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Mindestens ein Lebensmittel existiert nicht.');
      }
    }
    const categoryIds = [...new Set(body.categoryIds)];
    if (categoryIds.length > 0) {
      const ok = await db
        .select({ id: recipeCategories.id })
        .from(recipeCategories)
        .where(inArray(recipeCategories.id, categoryIds));
      if (ok.length !== categoryIds.length) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Mindestens eine Kategorie existiert nicht.');
      }
    }

    return db.transaction(async (tx) => {
      const columns = {
        name: body.name,
        description: body.description ?? null,
        servings: String(body.servings),
        prepMinutes: body.prepMinutes ?? null,
        totalMinutes: body.totalMinutes ?? null,
        difficulty: body.difficulty ?? null,
        rating: body.rating ?? null,
        isFavorite: body.isFavorite,
        notes: body.notes ?? null,
        sourceUrl: body.sourceUrl ?? null,
      };
      let recipeId = id;
      if (recipeId) {
        await tx
          .update(recipes)
          .set({ ...columns, updatedAt: sql`now()` })
          .where(eq(recipes.id, recipeId));
        await tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId));
        await tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, recipeId));
        await tx.delete(recipeCategoryLinks).where(eq(recipeCategoryLinks.recipeId, recipeId));
        await tx.delete(recipeTagLinks).where(eq(recipeTagLinks.recipeId, recipeId));
      } else {
        const [row] = await tx
          .insert(recipes)
          .values({ householdId, ...columns })
          .returning({ id: recipes.id });
        recipeId = row!.id;
      }

      if (body.ingredients.length > 0) {
        await tx.insert(recipeIngredients).values(
          body.ingredients.map((i, idx) => ({
            recipeId: recipeId!,
            position: idx + 1,
            groupLabel: i.groupLabel ?? null,
            rawText: i.rawText,
            foodId: i.foodId ?? null,
            amount: i.amount == null ? null : String(i.amount),
            unit: i.unit ?? null,
            preparation: i.preparation ?? null,
            optional: i.optional,
          })),
        );
      }
      if (body.steps.length > 0) {
        await tx
          .insert(recipeSteps)
          .values(
            body.steps.map((text, idx) => ({ recipeId: recipeId!, position: idx + 1, text })),
          );
      }
      if (categoryIds.length > 0) {
        await tx
          .insert(recipeCategoryLinks)
          .values(categoryIds.map((categoryId) => ({ recipeId: recipeId!, categoryId })));
      }

      // Tags: Schreibweise des zuerst angelegten Tags bleibt erhalten (Vergleich ohne Groß/Klein)
      const names: string[] = [];
      for (const t of body.tags) {
        if (!names.some((n) => n.toLowerCase() === t.toLowerCase())) names.push(t);
      }
      if (names.length > 0) {
        const existing = await tx
          .select({ id: tags.id, name: tags.name })
          .from(tags)
          .where(
            and(
              eq(tags.householdId, householdId),
              inArray(
                sql`lower(${tags.name})`,
                names.map((n) => n.toLowerCase()),
              ),
            ),
          );
        const have = new Map(existing.map((t) => [t.name.toLowerCase(), t.id]));
        const missing = names.filter((n) => !have.has(n.toLowerCase()));
        if (missing.length > 0) {
          const created = await tx
            .insert(tags)
            .values(missing.map((name) => ({ householdId, name })))
            .returning({ id: tags.id, name: tags.name });
          for (const t of created) have.set(t.name.toLowerCase(), t.id);
        }
        await tx
          .insert(recipeTagLinks)
          .values(names.map((n) => ({ recipeId: recipeId!, tagId: have.get(n.toLowerCase())! })));
      }
      return recipeId;
    });
  }
  const parseBody = (data: unknown): ReturnType<typeof recipeBodySchema.parse> =>
    parse(recipeBodySchema, data);

  // ---------------------------------------------------------------- Lesen

  async function detail(req: FastifyRequest, id: string, strategy: CostStrategy) {
    const [r] = await db.select().from(recipes).where(eq(recipes.id, id));
    if (!r) throw notFound('Rezept');
    if (r.archivedAt) await recomputeRecipes(db, hid(req), [id]);
    const [categories, tagRows, ingredients, steps, metricsRows, cookCount] = await Promise.all([
      db
        .select({ id: recipeCategories.id, name: recipeCategories.name })
        .from(recipeCategoryLinks)
        .innerJoin(recipeCategories, eq(recipeCategories.id, recipeCategoryLinks.categoryId))
        .where(eq(recipeCategoryLinks.recipeId, id))
        .orderBy(asc(recipeCategories.sortOrder)),
      db
        .select({ name: tags.name })
        .from(recipeTagLinks)
        .innerJoin(tags, eq(tags.id, recipeTagLinks.tagId))
        .where(eq(recipeTagLinks.recipeId, id))
        .orderBy(asc(tags.name)),
      db
        .select({
          id: recipeIngredients.id,
          position: recipeIngredients.position,
          groupLabel: recipeIngredients.groupLabel,
          rawText: recipeIngredients.rawText,
          foodId: recipeIngredients.foodId,
          foodName: foods.name,
          amount: recipeIngredients.amount,
          unit: recipeIngredients.unit,
          preparation: recipeIngredients.preparation,
          optional: recipeIngredients.optional,
        })
        .from(recipeIngredients)
        .leftJoin(foods, eq(foods.id, recipeIngredients.foodId))
        .where(eq(recipeIngredients.recipeId, id))
        .orderBy(asc(recipeIngredients.position)),
      db
        .select({ position: recipeSteps.position, text: recipeSteps.text })
        .from(recipeSteps)
        .where(eq(recipeSteps.recipeId, id))
        .orderBy(asc(recipeSteps.position)),
      db
        .select()
        .from(recipeMetrics)
        .where(and(eq(recipeMetrics.recipeId, id), eq(recipeMetrics.costStrategy, strategy))),
      db.select({ n: count() }).from(recipeCookLog).where(eq(recipeCookLog.recipeId, id)),
    ]);
    const m = metricsRows[0];
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      image: imageLinks(r.id, r.imagePath),
      servings: Number(r.servings),
      prepMinutes: r.prepMinutes,
      totalMinutes: r.totalMinutes,
      difficulty: r.difficulty,
      rating: r.rating,
      isFavorite: r.isFavorite,
      notes: r.notes,
      sourceUrl: r.sourceUrl,
      lastCookedOn: r.lastCookedOn,
      cookedCount: cookCount[0]?.n ?? 0,
      archived: r.archivedAt !== null,
      categories,
      tags: tagRows.map((t) => t.name),
      ingredients: ingredients.map((i) => ({ ...i, amount: num(i.amount) })),
      steps,
      metrics: toMetrics(m),
      calculation: m?.detail ?? null,
    };
  }

  app.post('/api/v1/recipes', async (req, reply) => {
    writer(req);
    const id = await writeRecipe(req, parseBody(req.body));
    await recomputeRecipes(db, hid(req), [id!]);
    return reply.status(201).send(await detail(req, id!, defaultStrategy(req)));
  });

  app.get('/api/v1/recipes/:id', async (req) => {
    const r = await ownRecipe(req);
    const { strategy } = parse(recipeDetailQuerySchema, req.query);
    await ensureFreshMetrics(db, hid(req));
    return detail(req, r.id, strategy ?? defaultStrategy(req));
  });

  app.put('/api/v1/recipes/:id', async (req) => {
    writer(req);
    const r = await ownRecipe(req);
    await writeRecipe(req, parseBody(req.body), r.id);
    await recomputeRecipes(db, hid(req), [r.id]);
    return detail(req, r.id, defaultStrategy(req));
  });

  // „Löschen“ archiviert; Kochprotokoll und Verknüpfungen bleiben erhalten.
  app.delete('/api/v1/recipes/:id', async (req, reply) => {
    writer(req);
    const r = await ownRecipe(req);
    if (!r.archivedAt) {
      await db
        .update(recipes)
        .set({ archivedAt: new Date(), updatedAt: sql`now()` })
        .where(eq(recipes.id, r.id));
    }
    return reply.status(204).send();
  });

  // ----------------------------------------------------------------- Liste

  app.get('/api/v1/recipes', async (req) => {
    const q = parse(listRecipesQuerySchema, req.query);
    const strategy = q.strategy ?? defaultStrategy(req);
    await ensureFreshMetrics(db, hid(req));

    const m = recipeMetrics;
    const timeExpr = sql`coalesce(${recipes.totalMinutes}, ${recipes.prepMinutes})`;
    const where: SQL[] = [eq(recipes.householdId, hid(req))];
    if (!q.archived) where.push(isNull(recipes.archivedAt));
    if (q.q) {
      where.push(
        or(sql`${recipes.name} ilike ${likePattern(q.q)}`, sql`${recipes.name} % ${q.q}`)!,
      );
    }
    if (q.favorite !== undefined) where.push(eq(recipes.isFavorite, q.favorite));
    if (q.category) {
      where.push(
        sql`exists (select 1 from recipe_category_links l where l.recipe_id = ${recipes.id} and l.category_id = ${q.category})`,
      );
    }
    if (q.tag) {
      where.push(
        sql`exists (select 1 from recipe_tag_links l join tags t on t.id = l.tag_id where l.recipe_id = ${recipes.id} and lower(t.name) = lower(${q.tag}))`,
      );
    }
    if (q.diet) where.push(sql`${q.diet} = any(${m.dietFlags})`);
    if (q.costPerServingMax !== undefined)
      where.push(sql`${m.costPerServingCents} <= ${q.costPerServingMax}`);
    if (q.costTotalMax !== undefined) where.push(sql`${m.totalCostCents} <= ${q.costTotalMax}`);
    if (q.kcalMin !== undefined) where.push(sql`${m.kcalPerServing} >= ${q.kcalMin}`);
    if (q.kcalMax !== undefined) where.push(sql`${m.kcalPerServing} <= ${q.kcalMax}`);
    if (q.proteinMin !== undefined) where.push(sql`${m.proteinPerServing} >= ${q.proteinMin}`);
    if (q.carbsMax !== undefined) where.push(sql`${m.carbsPerServing} <= ${q.carbsMax}`);
    if (q.fatMax !== undefined) where.push(sql`${m.fatPerServing} <= ${q.fatMax}`);
    if (q.fiberMin !== undefined) where.push(sql`${m.fiberPerServing} >= ${q.fiberMin}`);
    if (q.timeMax !== undefined) where.push(sql`${timeExpr} <= ${q.timeMax}`);
    if (q.complete === true) {
      where.push(sql`${m.costComplete} and ${m.requiredNutritionComplete}`);
    } else if (q.complete === false) {
      where.push(sql`not (${m.costComplete} and ${m.requiredNutritionComplete})`);
    }

    const sorts: Record<(typeof q)['sort'], { expr: SQL; dir: 'asc' | 'desc' }> = {
      name: { expr: sql`lower(${recipes.name})`, dir: 'asc' },
      costPerServing: { expr: sql`${m.costPerServingCents}`, dir: 'asc' },
      kcal: { expr: sql`${m.kcalPerServing}`, dir: 'asc' },
      protein: { expr: sql`${m.proteinPerServing}`, dir: 'desc' },
      time: { expr: timeExpr, dir: 'asc' },
      proteinPerEuro: { expr: sql`${m.proteinPerEuro}`, dir: 'desc' },
      lastCooked: { expr: sql`${recipes.lastCookedOn}`, dir: 'desc' },
    };
    const sort = sorts[q.sort];
    const dir = q.dir ?? sort.dir;
    const whereClause = and(...where);

    const join = and(eq(m.recipeId, recipes.id), eq(m.costStrategy, strategy));
    const [totalRow] = await db
      .select({ total: count() })
      .from(recipes)
      .leftJoin(m, join)
      .where(whereClause);
    const rows = await db
      .select({ recipe: recipes, metrics: m })
      .from(recipes)
      .leftJoin(m, join)
      .where(whereClause)
      .orderBy(sql`${sort.expr} ${sql.raw(dir)} nulls last`, asc(sql`lower(${recipes.name})`))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);

    const ids = rows.map((r) => r.recipe.id);
    const cats =
      ids.length === 0
        ? []
        : await db
            .select({
              recipeId: recipeCategoryLinks.recipeId,
              id: recipeCategories.id,
              name: recipeCategories.name,
            })
            .from(recipeCategoryLinks)
            .innerJoin(recipeCategories, eq(recipeCategories.id, recipeCategoryLinks.categoryId))
            .where(inArray(recipeCategoryLinks.recipeId, ids))
            .orderBy(asc(recipeCategories.sortOrder));

    return {
      items: rows.map(({ recipe: r, metrics }) => ({
        id: r.id,
        name: r.name,
        image: imageLinks(r.id, r.imagePath),
        servings: Number(r.servings),
        prepMinutes: r.prepMinutes,
        totalMinutes: r.totalMinutes,
        difficulty: r.difficulty,
        rating: r.rating,
        isFavorite: r.isFavorite,
        lastCookedOn: r.lastCookedOn,
        archived: r.archivedAt !== null,
        categories: cats.filter((c) => c.recipeId === r.id).map(({ id, name }) => ({ id, name })),
        metrics: toMetrics(metrics),
      })),
      total: totalRow?.total ?? 0,
      page: q.page,
      pageSize: q.pageSize,
      strategy,
    };
  });

  // -------------------------------------------------------------- Vergleich

  app.get('/api/v1/recipes/compare', async (req) => {
    const { ids, strategy: s } = parse(compareQuerySchema, req.query);
    const strategy = s ?? defaultStrategy(req);
    const unique = [...new Set(ids)];
    const found = await db
      .select()
      .from(recipes)
      .where(and(inArray(recipes.id, unique), eq(recipes.householdId, hid(req))));
    if (found.length !== unique.length) throw notFound('Rezept');
    await ensureFreshMetrics(db, hid(req));
    await recomputeRecipes(
      db,
      hid(req),
      found.filter((r) => r.archivedAt).map((r) => r.id),
    );
    const metricRows = await db
      .select()
      .from(recipeMetrics)
      .where(
        and(inArray(recipeMetrics.recipeId, unique), eq(recipeMetrics.costStrategy, strategy)),
      );
    return {
      strategy,
      items: unique.map((id) => {
        const r = found.find((x) => x.id === id)!;
        return {
          id,
          name: r.name,
          servings: Number(r.servings),
          totalMinutes: r.totalMinutes,
          archived: r.archivedAt !== null,
          metrics: toMetrics(metricRows.find((m) => m.recipeId === id)),
        };
      }),
    };
  });

  // ------------------------------------------------------ Live-Berechnung

  app.get('/api/v1/recipes/:id/calculate', async (req) => {
    const r = await ownRecipe(req);
    const query = parse(calculateQuerySchema, req.query);
    const strategy = query.strategy ?? defaultStrategy(req);

    const memberRows = await db
      .select()
      .from(householdMembers)
      .where(and(eq(householdMembers.householdId, hid(req)), eq(householdMembers.active, true)))
      .orderBy(asc(householdMembers.sortOrder), asc(householdMembers.createdAt));
    const members = memberRows.map((m) => ({
      id: m.id,
      name: m.name,
      portionFactor: dec(m.portionFactor),
    }));

    let target = dec(r.servings);
    if (query.servings === 'household') {
      if (members.length === 0) {
        throw new AppError(
          400,
          'NO_MEMBERS',
          'Es gibt keine aktiven Haushaltsmitglieder. Lege sie in den Einstellungen an.',
        );
      }
      target = householdServings(members);
    } else if (query.servings !== undefined) {
      target = dec(query.servings);
    }

    const [loaded] = await loadCalcRecipes(db, hid(req), [r.id]);
    const asOf = today();
    const result = calculateRecipe({
      servings: loaded!.servings,
      targetServings: target,
      costStrategy: strategy,
      asOf,
      ingredients: loaded!.ingredients,
      ...(query.perMember ? { members } : {}),
    });
    return {
      recipeId: r.id,
      strategy,
      asOf,
      memberNames: query.perMember
        ? Object.fromEntries(members.map((m) => [m.id, m.name]))
        : undefined,
      ...serializeResult(result),
    };
  });

  // Berechnet Kosten und Nährwerte für ein ungespeichertes Rezept (Live-Anzeige im Editor)
  app.post('/api/v1/recipes/preview', async (req) => {
    const body = parse(previewBodySchema, req.body);
    const strategy = body.strategy ?? defaultStrategy(req);
    const ids = [...new Set(body.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : [])))];
    if (ids.length > 0) {
      const ok = await db
        .select({ id: foods.id })
        .from(foods)
        .where(
          and(
            inArray(foods.id, ids),
            or(isNull(foods.householdId), eq(foods.householdId, hid(req))),
          ),
        );
      if (ok.length !== ids.length) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Mindestens ein Lebensmittel existiert nicht.');
      }
    }
    const foodMap = await loadCalcFoods(db, hid(req), ids);
    const asOf = today();
    const result = calculateRecipe({
      servings: dec(body.servings),
      targetServings: dec(body.servings),
      costStrategy: strategy,
      asOf,
      ingredients: body.ingredients.map((i, idx): CalcIngredient => {
        const food = i.foodId ? (foodMap.get(i.foodId) ?? null) : null;
        return {
          id: String(idx),
          name: food?.name ?? i.rawText,
          amount: i.amount == null ? null : dec(i.amount),
          unit: i.unit ?? null,
          optional: i.optional,
          food,
        };
      }),
    });
    return { strategy, asOf, ...serializeResult(result) };
  });

  // --------------------------------------------------------- Kochprotokoll

  app.post('/api/v1/recipes/:id/cooked', async (req, reply) => {
    writer(req);
    const r = await ownRecipe(req);
    const body = parse(cookedBodySchema, req.body);
    const cookedOn = body.cookedOn ?? today();
    if (new Date(cookedOn).toISOString().slice(0, 10) !== cookedOn) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Das Datum ist ungültig.');
    }
    if (cookedOn > today()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Das Datum liegt in der Zukunft.');
    }
    const [log] = await db
      .insert(recipeCookLog)
      .values({
        recipeId: r.id,
        cookedOn,
        servings: String(body.servings ?? r.servings),
        note: body.note ?? null,
      })
      .returning();
    // „zuletzt gekocht“ geht nie zurück, auch wenn ein älterer Termin nachgetragen wird
    await db
      .update(recipes)
      .set({
        lastCookedOn: sql`greatest(coalesce(${recipes.lastCookedOn}, ${cookedOn}::date), ${cookedOn}::date)`,
      })
      .where(eq(recipes.id, r.id));
    const [updated] = await db
      .select({ lastCookedOn: recipes.lastCookedOn })
      .from(recipes)
      .where(eq(recipes.id, r.id));
    return reply.status(201).send({
      id: log!.id,
      cookedOn: log!.cookedOn,
      servings: Number(log!.servings),
      note: log!.note,
      lastCookedOn: updated!.lastCookedOn,
    });
  });
}
