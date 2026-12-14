import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { PRICE_KINDS } from '@myfood/shared';
import { createdAt, oneOf, pk, updatedAt } from './common.js';
import { foods } from './foods.js';
import { households } from './household.js';

export const PRODUCT_SOURCES = ['manual', 'off'] as const;

export const stores = pgTable(
  'stores',
  {
    id: pk(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id),
    name: text('name').notNull(),
    /** z. B. 'rewe', 'penny': für spätere Preisquellen */
    chain: text('chain'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('stores_household_idx').on(t.householdId)],
);

/** Konkretes Handelsprodukt zu einem allgemeinen Lebensmittel. */
export const foodProducts = pgTable(
  'food_products',
  {
    id: pk(),
    householdId: uuid('household_id').references(() => households.id),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id),
    name: text('name').notNull(),
    brand: text('brand'),
    /** Packungsgröße in g bzw. ml (Bezugsgröße des Lebensmittels) */
    packageSize: numeric('package_size', { precision: 10, scale: 3 }).notNull(),
    ean: text('ean'),
    source: text('source').notNull().default('manual'),
    retrievedAt: timestamp('retrieved_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('food_products_package_size_check', sql`${t.packageSize} > 0`),
    check('food_products_source_check', oneOf(t.source, PRODUCT_SOURCES)),
    check('food_products_ean_check', sql`${t.ean} is null or ${t.ean} ~ '^[0-9]{8,14}$'`),
    uniqueIndex('food_products_ean_unique')
      .on(t.ean)
      .where(sql`${t.ean} is not null`),
    index('food_products_food_idx').on(t.foodId),
    index('food_products_name_trgm_idx').using('gin', t.name.op('gin_trgm_ops')),
  ],
);

/**
 * Preishistorie. Zeilen werden nur angehängt; ein Datenbank-Trigger verhindert UPDATE
 * (siehe Migration). Korrekturen erfolgen als neue Zeile.
 */
export const productPrices = pgTable(
  'product_prices',
  {
    id: pk(),
    productId: uuid('product_id')
      .notNull()
      .references(() => foodProducts.id),
    storeId: uuid('store_id').references(() => stores.id),
    priceCents: integer('price_cents').notNull(),
    /** Packungsgröße zum Zeitpunkt des Preises (Shrinkflation) */
    packageSize: numeric('package_size', { precision: 10, scale: 3 }).notNull(),
    /** Grundpreis in Cent pro kg bzw. l */
    unitPriceCentsPerK: numeric('unit_price_cents_per_k', {
      precision: 14,
      scale: 4,
    }).generatedAlwaysAs(sql`(price_cents::numeric * 1000 / nullif(package_size, 0))`),
    observedOn: date('observed_on', { mode: 'string' }).notNull(),
    kind: text('kind').notNull(),
    isOffer: boolean('is_offer').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    check('product_prices_price_check', sql`${t.priceCents} >= 0`),
    check('product_prices_package_size_check', sql`${t.packageSize} > 0`),
    check('product_prices_kind_check', oneOf(t.kind, PRICE_KINDS)),
    index('product_prices_product_date_idx').on(t.productId, t.observedOn.desc()),
  ],
);
