import {
  REQUIRED_NUTRIENT_CODES,
  aliasBodySchema,
  conversionsBodySchema,
  createFoodBodySchema,
  listFoodsQuerySchema,
  nutrientsBodySchema,
  searchFoodsQuerySchema,
  updateFoodBodySchema,
  type FoodListItem,
  type FoodSearchHit,
} from '@myfood/shared';
import { and, asc, count, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.js';
import {
  foodAliases,
  foodCategories,
  foodNutrients,
  foodProducts,
  foodUnitConversions,
  foods,
  nutritionSources,
  recipeIngredients,
  recipes,
} from '../../db/schema/index.js';
import { AppError, forbidden, notFound } from '../../errors.js';
import { parse } from '../../plugins/validate.js';
import { addAlias } from './aliases.js';
import { recomputeForFoods } from '../metrics/compute.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requiredList = sql.raw(REQUIRED_NUTRIENT_CODES.map((c) => `'${c}'`).join(', '));

/** LIKE-Sonderzeichen in Benutzereingaben entschärfen */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function writer(req: FastifyRequest) {
  if (req.auth!.user.role === 'viewer') throw forbidden('Betrachter dürfen nichts ändern.');
}

export function registerFoods(app: FastifyInstance, { db }: { db: Db }) {
  const hid = (req: FastifyRequest) => req.auth!.household.id;
  const visible = (req: FastifyRequest) =>
    or(isNull(foods.householdId), eq(foods.householdId, hid(req)))!;

  /** Lädt ein sichtbares Lebensmittel (404 bei fremden/unbekannten). */
  async function loadVisible(req: FastifyRequest) {
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) throw notFound('Lebensmittel');
    const [row] = await db
      .select()
      .from(foods)
      .where(and(eq(foods.id, id), visible(req)));
    if (!row) throw notFound('Lebensmittel');
    return row;
  }

  /** Wie loadVisible, aber nur für Lebensmittel des eigenen Haushalts (globale sind schreibgeschützt). */
  async function loadEditable(req: FastifyRequest) {
    writer(req);
    const row = await loadVisible(req);
    if (row.householdId === null) {
      throw forbidden('Globale Lebensmittel sind schreibgeschützt. Lege ein eigenes an.');
    }
    return row;
  }

  async function assertCategory(categoryId: string | null | undefined) {
    if (!categoryId) return;
    const [c] = await db
      .select({ id: foodCategories.id })
      .from(foodCategories)
      .where(eq(foodCategories.id, categoryId));
    if (!c) throw new AppError(400, 'VALIDATION_ERROR', 'Die Kategorie existiert nicht.');
  }

  async function assertNameFree(req: FastifyRequest, name: string, exceptId?: string) {
    const rows = await db
      .select({ id: foods.id })
      .from(foods)
      .where(and(visible(req), sql`lower(${foods.name}) = lower(${name})`));
    if (rows.some((r) => r.id !== exceptId)) {
      throw new AppError(409, 'FOOD_EXISTS', `Ein Lebensmittel „${name}“ gibt es schon.`);
    }
  }

  const hasNutrientsSql = sql<boolean>`(
    select count(distinct fn.nutrient_code) = ${REQUIRED_NUTRIENT_CODES.length}
    from food_nutrients fn
    where fn.food_id = ${foods.id} and fn.nutrient_code in (${requiredList})
  )`;
  const hasPriceSql = sql<boolean>`(
    ${foods.referencePriceCentsPerK} is not null or exists (
      select 1 from food_products p join product_prices pp on pp.product_id = p.id
      where p.food_id = ${foods.id}
    )
  )`;

  app.get('/api/v1/foods', async (req) => {
    const query = parse(listFoodsQuerySchema, req.query);
    const conditions: SQL[] = [visible(req)];
    if (query.q) {
      const like = likePattern(query.q);
      conditions.push(
        or(
          sql`${foods.name} ilike ${like}`,
          sql`${foods.name} % ${query.q}`,
          sql`exists (select 1 from food_aliases a where a.food_id = ${foods.id} and (a.household_id is null or a.household_id = ${hid(req)}) and a.alias ilike ${like})`,
        )!,
      );
    }
    if (query.category) conditions.push(eq(foods.categoryId, query.category));
    if (query.incomplete !== undefined) {
      const incomplete = sql`(not ${hasNutrientsSql} or not ${hasPriceSql})`;
      conditions.push(query.incomplete ? incomplete : sql`not ${incomplete}`);
    }
    const where = and(...conditions);

    const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(foods).where(where);
    const rows = await db
      .select({
        id: foods.id,
        name: foods.name,
        categoryId: foods.categoryId,
        categoryName: foodCategories.name,
        baseUnit: foods.baseUnit,
        dietFlags: foods.dietFlags,
        isBasic: foods.isBasic,
        householdId: foods.householdId,
        hasNutrients: hasNutrientsSql,
        hasPrice: hasPriceSql,
      })
      .from(foods)
      .leftJoin(foodCategories, eq(foodCategories.id, foods.categoryId))
      .where(where)
      .orderBy(
        ...(query.q
          ? [sql`similarity(${foods.name}, ${query.q}) desc`, asc(foods.name)]
          : [asc(foods.name)]),
      )
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const items: FoodListItem[] = rows.map(({ householdId, ...r }) => ({
      ...r,
      baseUnit: r.baseUnit as 'g' | 'ml',
      dietFlags: r.dietFlags as FoodListItem['dietFlags'],
      isGlobal: householdId === null,
      incomplete: !r.hasNutrients || !r.hasPrice,
    }));
    return { items, total, page: query.page, pageSize: query.pageSize };
  });

  // Schnellsuche für Autocomplete: Name oder Alias, Treffer am Wortanfang zuerst
  app.get('/api/v1/foods/search', async (req) => {
    const { q } = parse(searchFoodsQuerySchema, req.query);
    const like = likePattern(q);
    const prefix = `${like.slice(1)}`; // ohne führendes %
    const rows = await db.execute<{
      id: string;
      name: string;
      base_unit: 'g' | 'ml';
      matched_alias: string | null;
    }>(sql`
      select id, name, base_unit, matched_alias from (
        select f.id, f.name, f.base_unit,
          (select a.alias from food_aliases a
             where a.food_id = f.id and (a.household_id is null or a.household_id = ${hid(req)})
               and (a.alias ilike ${like} or a.alias % ${q})
             order by similarity(a.alias, ${q}) desc limit 1) as matched_alias,
          greatest(
            similarity(f.name, ${q}),
            coalesce((select max(similarity(a.alias, ${q})) from food_aliases a where a.food_id = f.id and (a.household_id is null or a.household_id = ${hid(req)})), 0)
          ) as score,
          (f.name ilike ${prefix}) as is_prefix,
          (f.name ilike ${like}) as is_contained
        from foods f
        where (f.household_id is null or f.household_id = ${hid(req)})
      ) s
      where is_contained or score > 0.2 or matched_alias is not null
      order by is_prefix desc, is_contained desc, score desc, name asc
      limit 10
    `);
    const hits: FoodSearchHit[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      baseUnit: r.base_unit,
      // Nur melden, wenn der Name selbst nicht passt
      matchedAlias: r.name.toLowerCase().includes(q.toLowerCase()) ? null : r.matched_alias,
    }));
    return hits;
  });

  app.post('/api/v1/foods', async (req, reply) => {
    writer(req);
    const body = parse(createFoodBodySchema, req.body);
    await assertCategory(body.categoryId);
    await assertNameFree(req, body.name);
    const [row] = await db
      .insert(foods)
      .values({
        householdId: hid(req),
        name: body.name,
        categoryId: body.categoryId ?? null,
        baseUnit: body.baseUnit,
        densityGPerMl: body.densityGPerMl == null ? null : String(body.densityGPerMl),
        dietFlags: body.dietFlags,
        seasonMonths: body.seasonMonths ?? null,
        referencePriceCentsPerK: body.referencePriceCentsPerK ?? null,
        isBasic: body.isBasic,
        notes: body.notes ?? null,
      })
      .returning({ id: foods.id });
    return reply.status(201).send(await detail(req, row!.id));
  });

  async function detail(req: FastifyRequest, id: string) {
    const [food] = await db
      .select()
      .from(foods)
      .where(and(eq(foods.id, id), visible(req)));
    if (!food) throw notFound('Lebensmittel');
    const [category, aliases, conversions, nutrientRows] = await Promise.all([
      food.categoryId
        ? db
            .select({ id: foodCategories.id, name: foodCategories.name })
            .from(foodCategories)
            .where(eq(foodCategories.id, food.categoryId))
            .then((r) => r[0] ?? null)
        : null,
      db
        .select({ id: foodAliases.id, alias: foodAliases.alias })
        .from(foodAliases)
        .where(
          and(
            eq(foodAliases.foodId, id),
            or(isNull(foodAliases.householdId), eq(foodAliases.householdId, hid(req))),
          ),
        )
        .orderBy(asc(foodAliases.alias)),
      db
        .select({ unit: foodUnitConversions.unit, baseAmount: foodUnitConversions.baseAmount })
        .from(foodUnitConversions)
        .where(eq(foodUnitConversions.foodId, id))
        .orderBy(asc(foodUnitConversions.unit)),
      db
        .select({
          code: foodNutrients.nutrientCode,
          per100: foodNutrients.per100,
          source: nutritionSources.code,
          qualityRank: nutritionSources.qualityRank,
          retrievedAt: foodNutrients.retrievedAt,
        })
        .from(foodNutrients)
        .innerJoin(nutritionSources, eq(nutritionSources.id, foodNutrients.sourceId))
        .where(eq(foodNutrients.foodId, id)),
    ]);

    // Je Nährwert zählt die Quelle mit dem niedrigsten quality_rank
    const best = new Map<string, number>();
    for (const n of nutrientRows) {
      best.set(n.code, Math.min(best.get(n.code) ?? Infinity, n.qualityRank));
    }
    const nutrients = nutrientRows
      .map((n) => ({
        code: n.code,
        per100: Number(n.per100),
        source: n.source,
        retrievedAt: n.retrievedAt.toISOString(),
        effective: n.qualityRank === best.get(n.code),
      }))
      .sort((a, b) => a.code.localeCompare(b.code) || Number(b.effective) - Number(a.effective));
    const effectiveCodes = new Set(nutrients.filter((n) => n.effective).map((n) => n.code));

    return {
      id: food.id,
      name: food.name,
      category,
      baseUnit: food.baseUnit,
      densityGPerMl: food.densityGPerMl === null ? null : Number(food.densityGPerMl),
      dietFlags: food.dietFlags,
      seasonMonths: food.seasonMonths,
      referencePriceCentsPerK: food.referencePriceCentsPerK,
      isBasic: food.isBasic,
      isGlobal: food.householdId === null,
      notes: food.notes,
      aliases,
      conversions: conversions.map((c) => ({ unit: c.unit, baseAmount: Number(c.baseAmount) })),
      nutrients,
      missingRequiredNutrients: REQUIRED_NUTRIENT_CODES.filter((c) => !effectiveCodes.has(c)),
    };
  }

  app.get('/api/v1/foods/:id', async (req) => detail(req, (await loadVisible(req)).id));

  app.patch('/api/v1/foods/:id', async (req) => {
    const food = await loadEditable(req);
    const body = parse(updateFoodBodySchema, req.body);
    if (body.categoryId !== undefined) await assertCategory(body.categoryId);
    if (body.name !== undefined) await assertNameFree(req, body.name, food.id);
    const { densityGPerMl, ...rest } = body;
    await db
      .update(foods)
      .set({
        ...rest,
        ...(densityGPerMl === undefined
          ? {}
          : { densityGPerMl: densityGPerMl === null ? null : String(densityGPerMl) }),
        updatedAt: sql`now()`,
      })
      .where(eq(foods.id, food.id));
    await recomputeForFoods(db, hid(req), [food.id]);
    return detail(req, food.id);
  });

  async function usageOf(req: FastifyRequest, foodId: string) {
    return db
      .select({
        recipeId: recipes.id,
        name: recipes.name,
        archived: sql<boolean>`${recipes.archivedAt} is not null`,
        amount: recipeIngredients.amount,
        unit: recipeIngredients.unit,
      })
      .from(recipeIngredients)
      .innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
      .where(and(eq(recipeIngredients.foodId, foodId), eq(recipes.householdId, hid(req))))
      .orderBy(asc(recipes.name));
  }

  app.get('/api/v1/foods/:id/usage', async (req) => {
    const food = await loadVisible(req);
    const rows = await usageOf(req, food.id);
    return {
      recipes: rows.map((r) => ({
        id: r.recipeId,
        name: r.name,
        archived: r.archived,
        amount: r.amount === null ? null : Number(r.amount),
        unit: r.unit,
      })),
    };
  });

  // Löschen nur, solange kein Rezept und kein Produkt das Lebensmittel braucht
  app.delete('/api/v1/foods/:id', async (req, reply) => {
    const food = await loadEditable(req);
    const [{ recipeCount } = { recipeCount: 0 }] = await db
      .select({ recipeCount: count() })
      .from(recipeIngredients)
      .where(eq(recipeIngredients.foodId, food.id));
    const [{ productCount } = { productCount: 0 }] = await db
      .select({ productCount: count() })
      .from(foodProducts)
      .where(eq(foodProducts.foodId, food.id));
    if (recipeCount > 0 || productCount > 0) {
      throw new AppError(
        409,
        'IN_USE',
        'Das Lebensmittel wird noch verwendet und kann nicht gelöscht werden.',
        { recipeIngredients: recipeCount, products: productCount },
      );
    }
    await db.delete(foods).where(eq(foods.id, food.id));
    return reply.status(204).send();
  });

  // Manuelle Nährwerte ersetzen alle bisherigen manuellen Werte; nicht genannte werden entfernt.
  app.put('/api/v1/foods/:id/nutrients', async (req) => {
    const food = await loadEditable(req);
    const { values } = parse(nutrientsBodySchema, req.body);
    const [source] = await db
      .select({ id: nutritionSources.id })
      .from(nutritionSources)
      .where(eq(nutritionSources.code, 'manual'));
    if (!source) throw new AppError(500, 'INTERNAL', 'Nährwertquelle „manual“ fehlt (Seed).');
    const entries = Object.entries(values);
    await db.transaction(async (tx) => {
      await tx
        .delete(foodNutrients)
        .where(and(eq(foodNutrients.foodId, food.id), eq(foodNutrients.sourceId, source.id)));
      if (entries.length > 0) {
        await tx.insert(foodNutrients).values(
          entries.map(([code, value]) => ({
            foodId: food.id,
            nutrientCode: code,
            per100: String(value),
            sourceId: source.id,
          })),
        );
      }
    });
    await recomputeForFoods(db, hid(req), [food.id]);
    return detail(req, food.id);
  });

  app.get('/api/v1/foods/:id/conversions', async (req) => {
    const food = await loadVisible(req);
    return (await detail(req, food.id)).conversions;
  });

  app.put('/api/v1/foods/:id/conversions', async (req) => {
    const food = await loadEditable(req);
    const { conversions } = parse(conversionsBodySchema, req.body);
    await db.transaction(async (tx) => {
      await tx.delete(foodUnitConversions).where(eq(foodUnitConversions.foodId, food.id));
      if (conversions.length > 0) {
        await tx.insert(foodUnitConversions).values(
          conversions.map((c) => ({
            foodId: food.id,
            unit: c.unit,
            baseAmount: String(c.baseAmount),
          })),
        );
      }
    });
    await recomputeForFoods(db, hid(req), [food.id]);
    return (await detail(req, food.id)).conversions;
  });

  // Aliase gehören dem Haushalt, der sie anlegt: auch globale Lebensmittel können eigene Schreibweisen erhalten.
  app.post('/api/v1/foods/:id/aliases', async (req, reply) => {
    writer(req);
    const food = await loadVisible(req);
    const { alias } = parse(aliasBodySchema, req.body);
    const result = await addAlias(db, hid(req), food, alias);
    if (!result.created) {
      throw new AppError(
        409,
        'ALIAS_EXISTS',
        `„${alias}“ ist schon als Name oder Alias vorhanden.`,
      );
    }
    return reply.status(201).send(result.alias);
  });

  app.delete('/api/v1/foods/:id/aliases/:aliasId', async (req, reply) => {
    writer(req);
    const food = await loadVisible(req);
    const { aliasId } = req.params as { aliasId: string };
    if (!UUID.test(aliasId)) throw notFound('Alias');
    const rows = await db
      .delete(foodAliases)
      .where(
        and(
          eq(foodAliases.id, aliasId),
          eq(foodAliases.foodId, food.id),
          // Alias ohne Haushalt an einem eigenen Lebensmittel gehört diesem Haushalt
          food.householdId === hid(req)
            ? or(eq(foodAliases.householdId, hid(req)), isNull(foodAliases.householdId))
            : eq(foodAliases.householdId, hid(req)),
        ),
      )
      .returning({ id: foodAliases.id });
    if (rows.length === 0) throw notFound('Alias');
    return reply.status(204).send();
  });
}
