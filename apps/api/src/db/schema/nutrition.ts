import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { NUTRIENT_CODES } from '@myfood/shared';
import { oneOf, pk } from './common.js';
import { foods } from './foods.js';
import { foodProducts } from './products.js';

export const nutritionSources = pgTable('nutrition_sources', {
  id: pk(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  license: text('license'),
  url: text('url'),
  /** niedrig = vertrauenswürdiger: manuell < Etikett < BLS < Open Food Facts */
  qualityRank: integer('quality_rank').notNull(),
});

export const nutrientDefinitions = pgTable(
  'nutrient_definitions',
  {
    code: text('code').primaryKey(),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    required: boolean('required').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    check('nutrient_definitions_code_check', oneOf(t.code, NUTRIENT_CODES)),
    check('nutrient_definitions_unit_check', oneOf(t.unit, ['kcal', 'g'])),
  ],
);

/**
 * Nährwerte pro 100 g bzw. 100 ml, für ein Lebensmittel oder ein Produkt, mit Herkunft.
 * Ein fehlender Eintrag heißt „unbekannt“, nie 0.
 */
export const foodNutrients = pgTable(
  'food_nutrients',
  {
    id: pk(),
    foodId: uuid('food_id').references(() => foods.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => foodProducts.id, { onDelete: 'cascade' }),
    nutrientCode: text('nutrient_code')
      .notNull()
      .references(() => nutrientDefinitions.code),
    per100: numeric('per_100', { precision: 10, scale: 3 }).notNull(),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => nutritionSources.id),
    retrievedAt: timestamp('retrieved_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('food_nutrients_target_check', sql`num_nonnulls(${t.foodId}, ${t.productId}) = 1`),
    check('food_nutrients_value_check', sql`${t.per100} >= 0`),
    unique('food_nutrients_unique')
      .on(t.foodId, t.productId, t.nutrientCode, t.sourceId)
      .nullsNotDistinct(),
    index('food_nutrients_food_idx').on(t.foodId),
    index('food_nutrients_product_idx').on(t.productId),
  ],
);
