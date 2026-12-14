import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { UNIT_CODES } from '@myfood/shared';
import { createdAt, pk, updatedAt } from './common.js';
import { foods } from './foods.js';
import { households } from './household.js';

export const recipeCategories = pgTable('recipe_categories', {
  id: pk(),
  name: text('name').notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const tags = pgTable(
  'tags',
  {
    id: pk(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id),
    name: text('name').notNull(),
  },
  (t) => [unique('tags_household_name_unique').on(t.householdId, t.name)],
);

export const recipes = pgTable(
  'recipes',
  {
    id: pk(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id),
    name: text('name').notNull(),
    description: text('description'),
    imagePath: text('image_path'),
    /** Standardportionen, für die die Zutatenmengen geschrieben sind */
    servings: numeric('servings', { precision: 5, scale: 2 }).notNull(),
    prepMinutes: integer('prep_minutes'),
    totalMinutes: integer('total_minutes'),
    difficulty: smallint('difficulty'),
    rating: smallint('rating'),
    isFavorite: boolean('is_favorite').notNull().default(false),
    notes: text('notes'),
    /** Varianten verweisen auf das Ausgangsrezept (Phase 4) */
    parentRecipeId: uuid('parent_recipe_id').references((): AnyPgColumn => recipes.id),
    variantLabel: text('variant_label'),
    sourceUrl: text('source_url'),
    lastCookedOn: date('last_cooked_on', { mode: 'string' }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('recipes_servings_check', sql`${t.servings} > 0`),
    check(
      'recipes_difficulty_check',
      sql`${t.difficulty} is null or ${t.difficulty} between 1 and 3`,
    ),
    check('recipes_rating_check', sql`${t.rating} is null or ${t.rating} between 1 and 5`),
    check(
      'recipes_minutes_check',
      sql`(${t.prepMinutes} is null or ${t.prepMinutes} >= 0) and (${t.totalMinutes} is null or ${t.totalMinutes} >= 0)`,
    ),
    index('recipes_household_idx').on(t.householdId),
    index('recipes_name_trgm_idx').using('gin', t.name.op('gin_trgm_ops')),
    index('recipes_parent_idx').on(t.parentRecipeId),
  ],
);

export const recipeCategoryLinks = pgTable(
  'recipe_category_links',
  {
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => recipeCategories.id),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.categoryId] })],
);

export const recipeTagLinks = pgTable(
  'recipe_tag_links',
  {
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.tagId] })],
);

export const recipeIngredients = pgTable(
  'recipe_ingredients',
  {
    id: pk(),
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    groupLabel: text('group_label'),
    /** Originaleingabe, z. B. „2 EL Olivenöl“ */
    rawText: text('raw_text').notNull(),
    /** null = noch keinem Lebensmittel zugeordnet */
    foodId: uuid('food_id').references(() => foods.id),
    /** null bei „nach Geschmack“ */
    amount: numeric('amount', { precision: 10, scale: 3 }),
    unit: text('unit'),
    preparation: text('preparation'),
    optional: boolean('optional').notNull().default(false),
  },
  (t) => [
    unique('recipe_ingredients_position_unique').on(t.recipeId, t.position),
    check('recipe_ingredients_amount_check', sql`${t.amount} is null or ${t.amount} >= 0`),
    check(
      'recipe_ingredients_unit_check',
      sql`${t.unit} is null or ${t.unit} in (${sql.raw(UNIT_CODES.map((u) => `'${u}'`).join(', '))})`,
    ),
    index('recipe_ingredients_food_idx').on(t.foodId),
  ],
);

export const recipeSteps = pgTable(
  'recipe_steps',
  {
    id: pk(),
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    text: text('text').notNull(),
  },
  (t) => [unique('recipe_steps_position_unique').on(t.recipeId, t.position)],
);

export const recipeCookLog = pgTable(
  'recipe_cook_log',
  {
    id: pk(),
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    cookedOn: date('cooked_on', { mode: 'string' }).notNull(),
    servings: numeric('servings', { precision: 5, scale: 2 }).notNull(),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    check('recipe_cook_log_servings_check', sql`${t.servings} > 0`),
    index('recipe_cook_log_recipe_idx').on(t.recipeId, t.cookedOn.desc()),
  ],
);
