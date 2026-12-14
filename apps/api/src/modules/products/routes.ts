import {
  createPriceBodySchema,
  createProductBodySchema,
  createStoreBodySchema,
  listProductsQuerySchema,
  lookupQuerySchema,
  updateProductBodySchema,
} from '@myfood/shared';
import { and, asc, count, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.js';
import {
  foodNutrients,
  foodProducts,
  foods,
  nutritionSources,
  productPrices,
  stores,
} from '../../db/schema/index.js';
import { AppError, forbidden, notFound } from '../../errors.js';
import { parse } from '../../plugins/validate.js';
import { recomputeForFoods } from '../metrics/compute.js';
import { ProviderError, type FoodDataProvider } from '../food-data/provider.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const today = () => new Date().toISOString().slice(0, 10);

function writer(req: FastifyRequest) {
  if (req.auth!.user.role === 'viewer') throw forbidden('Betrachter dürfen nichts ändern.');
}

interface Deps {
  db: Db;
  foodData: FoodDataProvider;
}

export function registerProducts(app: FastifyInstance, { db, foodData }: Deps) {
  const hid = (req: FastifyRequest) => req.auth!.household.id;
  const idParam = (req: FastifyRequest, what: string) => {
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) throw notFound(what);
    return id;
  };

  // ---------------------------------------------------------------- Händler

  app.get('/api/v1/stores', async (req) => {
    const rows = await db
      .select({ id: stores.id, name: stores.name, chain: stores.chain })
      .from(stores)
      .where(eq(stores.householdId, hid(req)))
      .orderBy(asc(stores.name));
    return rows;
  });

  app.post('/api/v1/stores', async (req, reply) => {
    writer(req);
    const body = parse(createStoreBodySchema, req.body);
    const clash = await db
      .select({ id: stores.id })
      .from(stores)
      .where(
        and(eq(stores.householdId, hid(req)), sql`lower(${stores.name}) = lower(${body.name})`),
      );
    if (clash.length > 0) {
      throw new AppError(409, 'STORE_EXISTS', `Einen Händler „${body.name}“ gibt es schon.`);
    }
    const [row] = await db
      .insert(stores)
      .values({ householdId: hid(req), name: body.name, chain: body.chain ?? null })
      .returning({ id: stores.id, name: stores.name, chain: stores.chain });
    return reply.status(201).send(row);
  });

  // --------------------------------------------------------------- Produkte

  /** Ein Lebensmittel muss dem Haushalt gehören oder global sein. */
  async function assertFoodVisible(req: FastifyRequest, foodId: string) {
    const [f] = await db
      .select({ id: foods.id })
      .from(foods)
      .where(
        and(eq(foods.id, foodId), or(isNull(foods.householdId), eq(foods.householdId, hid(req)))),
      );
    if (!f) throw new AppError(400, 'VALIDATION_ERROR', 'Das Lebensmittel existiert nicht.');
  }

  async function assertEanFree(ean: string | null | undefined, exceptId?: string) {
    if (!ean) return;
    const [row] = await db
      .select({ id: foodProducts.id })
      .from(foodProducts)
      .where(eq(foodProducts.ean, ean));
    if (row && row.id !== exceptId) {
      throw new AppError(409, 'EAN_EXISTS', 'Zu dieser EAN gibt es schon ein Produkt.');
    }
  }

  async function ownProduct(req: FastifyRequest) {
    const id = idParam(req, 'Produkt');
    const [row] = await db
      .select()
      .from(foodProducts)
      .where(and(eq(foodProducts.id, id), eq(foodProducts.householdId, hid(req))));
    if (!row) throw notFound('Produkt');
    return row;
  }

  const latestPrice = sql<{
    priceCents: number;
    observedOn: string;
    unitPriceCentsPerK: string;
    storeName: string | null;
  } | null>`(
    select json_build_object(
      'priceCents', pp.price_cents,
      'observedOn', pp.observed_on,
      'unitPriceCentsPerK', pp.unit_price_cents_per_k::text,
      'storeName', s.name)
    from product_prices pp left join stores s on s.id = pp.store_id
    where pp.product_id = ${foodProducts.id}
    order by pp.observed_on desc, pp.created_at desc limit 1
  )`;

  async function productView(id: string) {
    const [row] = await db
      .select({
        id: foodProducts.id,
        foodId: foodProducts.foodId,
        foodName: foods.name,
        name: foodProducts.name,
        brand: foodProducts.brand,
        packageSize: foodProducts.packageSize,
        ean: foodProducts.ean,
        source: foodProducts.source,
        retrievedAt: foodProducts.retrievedAt,
        latestPrice,
      })
      .from(foodProducts)
      .innerJoin(foods, eq(foods.id, foodProducts.foodId))
      .where(eq(foodProducts.id, id));
    if (!row) throw notFound('Produkt');
    return {
      ...row,
      packageSize: Number(row.packageSize),
      retrievedAt: row.retrievedAt?.toISOString() ?? null,
    };
  }

  app.get('/api/v1/products', async (req) => {
    const query = parse(listProductsQuerySchema, req.query);
    const conditions: SQL[] = [eq(foodProducts.householdId, hid(req))];
    if (query.foodId) conditions.push(eq(foodProducts.foodId, query.foodId));
    if (query.q) {
      const like = likePattern(query.q);
      conditions.push(
        or(sql`${foodProducts.name} ilike ${like}`, sql`${foodProducts.brand} ilike ${like}`)!,
      );
    }
    const rows = await db
      .select({
        id: foodProducts.id,
        foodId: foodProducts.foodId,
        foodName: foods.name,
        name: foodProducts.name,
        brand: foodProducts.brand,
        packageSize: foodProducts.packageSize,
        ean: foodProducts.ean,
        source: foodProducts.source,
        retrievedAt: foodProducts.retrievedAt,
        latestPrice,
      })
      .from(foodProducts)
      .innerJoin(foods, eq(foods.id, foodProducts.foodId))
      .where(and(...conditions))
      .orderBy(asc(foods.name), asc(foodProducts.name));
    return rows.map((r) => ({
      ...r,
      packageSize: Number(r.packageSize),
      retrievedAt: r.retrievedAt?.toISOString() ?? null,
    }));
  });

  // Abfrage beim Anbieter; speichert nichts, der Nutzer bestätigt erst im Formular.
  app.get(
    '/api/v1/products/lookup',
    { config: { rateLimit: { max: 30, timeWindow: 60_000 } } },
    async (req) => {
      const { ean } = parse(lookupQuerySchema, req.query);
      try {
        const found = await foodData.getProductByBarcode(ean);
        if (!found) {
          throw new AppError(
            404,
            'PRODUCT_NOT_FOUND',
            'Diese EAN ist beim Anbieter nicht bekannt.',
          );
        }
        return found;
      } catch (err) {
        if (err instanceof ProviderError) {
          req.log.warn({ err }, 'Produktabfrage fehlgeschlagen');
          throw new AppError(
            502,
            'PROVIDER_UNAVAILABLE',
            'Der Produktdienst antwortet gerade nicht. Du kannst das Produkt manuell anlegen.',
          );
        }
        throw err;
      }
    },
  );

  app.post('/api/v1/products', async (req, reply) => {
    writer(req);
    const body = parse(createProductBodySchema, req.body);
    await assertFoodVisible(req, body.foodId);
    await assertEanFree(body.ean);
    const entries = Object.entries(body.nutrients ?? {});
    const sourceCode = body.source === 'off' ? 'off' : 'label';

    const id = await db.transaction(async (tx) => {
      const [product] = await tx
        .insert(foodProducts)
        .values({
          householdId: hid(req),
          foodId: body.foodId,
          name: body.name,
          brand: body.brand ?? null,
          packageSize: String(body.packageSize),
          ean: body.ean ?? null,
          source: body.source,
          retrievedAt: body.source === 'off' ? new Date() : null,
        })
        .returning({ id: foodProducts.id });
      if (entries.length > 0) {
        const [source] = await tx
          .select({ id: nutritionSources.id })
          .from(nutritionSources)
          .where(eq(nutritionSources.code, sourceCode));
        if (!source) throw new AppError(500, 'INTERNAL', `Nährwertquelle „${sourceCode}“ fehlt.`);
        await tx.insert(foodNutrients).values(
          entries.map(([code, value]) => ({
            productId: product!.id,
            nutrientCode: code,
            per100: String(value),
            sourceId: source.id,
          })),
        );
      }
      return product!.id;
    });
    return reply.status(201).send(await withNutrients(id));
  });

  async function withNutrients(id: string) {
    const view = await productView(id);
    const nutrients = await db
      .select({
        code: foodNutrients.nutrientCode,
        per100: foodNutrients.per100,
        source: nutritionSources.code,
      })
      .from(foodNutrients)
      .innerJoin(nutritionSources, eq(nutritionSources.id, foodNutrients.sourceId))
      .where(eq(foodNutrients.productId, id))
      .orderBy(asc(foodNutrients.nutrientCode));
    return { ...view, nutrients: nutrients.map((n) => ({ ...n, per100: Number(n.per100) })) };
  }

  app.get('/api/v1/products/:id', async (req) => withNutrients((await ownProduct(req)).id));

  app.patch('/api/v1/products/:id', async (req) => {
    writer(req);
    const product = await ownProduct(req);
    const body = parse(updateProductBodySchema, req.body);
    if (body.foodId) await assertFoodVisible(req, body.foodId);
    if (body.ean !== undefined) await assertEanFree(body.ean, product.id);
    const { packageSize, ...rest } = body;
    await db
      .update(foodProducts)
      .set({
        ...rest,
        ...(packageSize === undefined ? {} : { packageSize: String(packageSize) }),
        updatedAt: sql`now()`,
      })
      .where(eq(foodProducts.id, product.id));
    // Wechselt das Produkt das Lebensmittel, ändern sich die Preise beider Lebensmittel
    await recomputeForFoods(db, hid(req), [product.foodId, ...(body.foodId ? [body.foodId] : [])]);
    return withNutrients(product.id);
  });

  // Mit Preishistorie ist ein Produkt nicht löschbar: die Historie bleibt erhalten.
  app.delete('/api/v1/products/:id', async (req, reply) => {
    writer(req);
    const product = await ownProduct(req);
    const [{ prices } = { prices: 0 }] = await db
      .select({ prices: count() })
      .from(productPrices)
      .where(eq(productPrices.productId, product.id));
    if (prices > 0) {
      throw new AppError(
        409,
        'HAS_PRICES',
        'Das Produkt hat erfasste Preise und kann nicht gelöscht werden.',
        { prices },
      );
    }
    await db.delete(foodProducts).where(eq(foodProducts.id, product.id));
    return reply.status(204).send();
  });

  // ----------------------------------------------------------------- Preise

  const priceRow = {
    id: productPrices.id,
    priceCents: productPrices.priceCents,
    packageSize: productPrices.packageSize,
    unitPriceCentsPerK: sql<string>`${productPrices.unitPriceCentsPerK}::text`,
    observedOn: productPrices.observedOn,
    kind: productPrices.kind,
    isOffer: productPrices.isOffer,
    storeId: productPrices.storeId,
    storeName: stores.name,
  };
  const toPrice = <T extends { packageSize: string }>(r: T) => ({
    ...r,
    packageSize: Number(r.packageSize),
  });

  app.get('/api/v1/products/:id/prices', async (req) => {
    const product = await ownProduct(req);
    const rows = await db
      .select(priceRow)
      .from(productPrices)
      .leftJoin(stores, eq(stores.id, productPrices.storeId))
      .where(eq(productPrices.productId, product.id))
      .orderBy(desc(productPrices.observedOn), desc(productPrices.createdAt));
    return rows.map(toPrice);
  });

  // Preise werden nur angehängt; eine Korrektur ist ein neuer Eintrag.
  app.post('/api/v1/products/:id/prices', async (req, reply) => {
    writer(req);
    const product = await ownProduct(req);
    const body = parse(createPriceBodySchema, req.body);
    const observedOn = body.observedOn ?? today();
    if (
      Number.isNaN(Date.parse(observedOn)) ||
      new Date(observedOn).toISOString().slice(0, 10) !== observedOn
    ) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Das Datum ist ungültig.');
    }
    if (observedOn > today()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Das Datum liegt in der Zukunft.');
    }
    if (body.storeId) {
      const [s] = await db
        .select({ id: stores.id })
        .from(stores)
        .where(and(eq(stores.id, body.storeId), eq(stores.householdId, hid(req))));
      if (!s) throw new AppError(400, 'VALIDATION_ERROR', 'Der Händler existiert nicht.');
    }
    const [row] = await db
      .insert(productPrices)
      .values({
        productId: product.id,
        storeId: body.storeId ?? null,
        priceCents: body.priceCents,
        packageSize: String(body.packageSize ?? product.packageSize),
        observedOn,
        kind: body.kind,
        isOffer: body.isOffer,
      })
      .returning({ id: productPrices.id });
    await recomputeForFoods(db, hid(req), [product.foodId]);
    const [price] = await db
      .select(priceRow)
      .from(productPrices)
      .leftJoin(stores, eq(stores.id, productPrices.storeId))
      .where(eq(productPrices.id, row!.id));
    return reply.status(201).send(toPrice(price!));
  });
}
