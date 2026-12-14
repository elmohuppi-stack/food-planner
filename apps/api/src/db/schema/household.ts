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
  uuid,
} from 'drizzle-orm/pg-core';
import { COST_STRATEGIES } from '@myfood/shared';
import { createdAt, oneOf, pk, updatedAt } from './common.js';

export const USER_ROLES = ['owner', 'member', 'viewer'] as const;

export const households = pgTable(
  'households',
  {
    id: pk(),
    name: text('name').notNull(),
    defaultCostStrategy: text('default_cost_strategy').notNull().default('last_purchase'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('households_cost_strategy_check', oneOf(t.defaultCostStrategy, COST_STRATEGIES))],
);

export const users = pgTable(
  'users',
  {
    id: pk(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name'),
    role: text('role').notNull().default('owner'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('users_role_check', oneOf(t.role, USER_ROLES)),
    check('users_email_lowercase_check', sql`${t.email} = lower(${t.email})`),
    index('users_household_idx').on(t.householdId),
  ],
);

export const householdMembers = pgTable(
  'household_members',
  {
    id: pk(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id),
    name: text('name').notNull(),
    /** Portionsgröße relativ zur Standardportion: Erwachsene 1,00, Kinder z. B. 0,60 */
    portionFactor: numeric('portion_factor', { precision: 4, scale: 2 }).notNull().default('1.00'),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('household_members_factor_check', sql`${t.portionFactor} > 0`),
    index('household_members_household_idx').on(t.householdId),
  ],
);

/** Serverseitige Sitzungen. Gespeichert wird nur der Hash des Tokens, nie das Token selbst. */
export const sessions = pgTable(
  'sessions',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);
