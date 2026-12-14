import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { DIET_FLAGS, UNIT_CODES } from '@myfood/shared';
import { createdAt, oneOf, pk, updatedAt } from './common.js';
import { households } from './household.js';

export const foodCategories = pgTable('food_categories', {
  id: pk(),
  name: text('name').notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(0),
});

/** Allgemeines Lebensmittel („Magerquark“), unabhängig von konkreten Handelsprodukten. */
export const foods = pgTable(
  'foods',
  {
    id: pk(),
    /** null = globaler Stammdatensatz (z. B. aus dem BLS) */
    householdId: uuid('household_id').references(() => households.id),
    name: text('name').notNull(),
    categoryId: uuid('category_id').references(() => foodCategories.id),
    /** Bezugsgröße für Nährwerte und Preise */
    baseUnit: text('base_unit').notNull(),
    densityGPerMl: numeric('density_g_per_ml', { precision: 6, scale: 3 }),
    dietFlags: text('diet_flags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    seasonMonths: integer('season_months').array(),
    /** Referenzpreis in Cent pro kg bzw. l */
    referencePriceCentsPerK: numeric('reference_price_cents_per_k', { precision: 12, scale: 4 }),
    blsCode: text('bls_code').unique(),
    /** Roh/unverarbeitet: wird bei der Zutatenzuordnung bevorzugt */
    isBasic: boolean('is_basic').notNull().default(false),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('foods_base_unit_check', oneOf(t.baseUnit, ['g', 'ml'])),
    check('foods_density_check', sql`${t.densityGPerMl} is null or ${t.densityGPerMl} > 0`),
    check(
      'foods_diet_flags_check',
      sql`${t.dietFlags} <@ ARRAY[${sql.raw(DIET_FLAGS.map((f) => `'${f}'`).join(','))}]::text[]`,
    ),
    check(
      'foods_season_months_check',
      sql`${t.seasonMonths} is null or ${t.seasonMonths} <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]`,
    ),
    check(
      'foods_reference_price_check',
      sql`${t.referencePriceCentsPerK} is null or ${t.referencePriceCentsPerK} >= 0`,
    ),
    index('foods_name_trgm_idx').using('gin', t.name.op('gin_trgm_ops')),
    index('foods_category_idx').on(t.categoryId),
    index('foods_household_idx').on(t.householdId),
  ],
);

/** Alternative Schreibweisen für die Zutatenerkennung („Hühnerbrust“ → Hähnchenbrust). */
export const foodAliases = pgTable(
  'food_aliases',
  {
    id: pk(),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    /**
     * Haushalt, der den Alias angelegt hat. So können Haushalte auch globale Lebensmittel (BLS)
     * mit eigenen Schreibweisen versehen, ohne dass es andere sehen. null = für alle sichtbar.
     */
    householdId: uuid('household_id').references(() => households.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('food_aliases_food_household_alias_unique')
      .on(t.foodId, t.householdId, t.alias)
      .nullsNotDistinct(),
    index('food_aliases_alias_trgm_idx').using('gin', t.alias.op('gin_trgm_ops')),
  ],
);

/** Wie viel g bzw. ml (je nach Bezugsgröße des Lebensmittels) eine Einheit ergibt. */
export const foodUnitConversions = pgTable(
  'food_unit_conversions',
  {
    id: pk(),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    unit: text('unit').notNull(),
    baseAmount: numeric('base_amount', { precision: 10, scale: 3 }).notNull(),
    source: text('source').notNull().default('manual'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('food_unit_conversions_food_unit_unique').on(t.foodId, t.unit),
    check('food_unit_conversions_unit_check', oneOf(t.unit, UNIT_CODES)),
    check('food_unit_conversions_amount_check', sql`${t.baseAmount} > 0`),
  ],
);

export const foodAlternatives = pgTable(
  'food_alternatives',
  {
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    alternativeFoodId: uuid('alternative_food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    note: text('note'),
  },
  (t) => [
    primaryKey({ columns: [t.foodId, t.alternativeFoodId] }),
    check('food_alternatives_distinct_check', sql`${t.foodId} <> ${t.alternativeFoodId}`),
  ],
);
