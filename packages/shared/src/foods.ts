import { z } from 'zod';
import { DIET_FLAGS, NUTRIENT_CODES } from './domain.js';
import { UNITS, UNIT_CODES } from './units.js';

const name = z.string().trim().min(1).max(120);
const dietFlags = z
  .array(z.enum(DIET_FLAGS))
  .max(DIET_FLAGS.length)
  .transform((flags) => [...new Set(flags)]);
const seasonMonths = z
  .array(z.number().int().min(1).max(12))
  .max(12)
  .transform((m) => [...new Set(m)].sort((a, b) => a - b));
/** Geldbeträge in Cent als Dezimalstring (max. 4 Nachkommastellen); Zahlen werden akzeptiert. */
const centsPerK = z.coerce
  .string()
  .regex(/^\d{1,8}(\.\d{1,4})?$/, 'Ungültiger Betrag (Cent pro kg bzw. l).');
const density = z.number().gt(0).max(20);

export const createFoodBodySchema = z.object({
  name,
  categoryId: z.uuid().nullable().optional(),
  baseUnit: z.enum(['g', 'ml']).default('g'),
  densityGPerMl: density.nullable().optional(),
  dietFlags: dietFlags.default([]),
  seasonMonths: seasonMonths.nullable().optional(),
  referencePriceCentsPerK: centsPerK.nullable().optional(),
  isBasic: z.boolean().default(false),
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type CreateFoodBody = z.input<typeof createFoodBodySchema>;

export const updateFoodBodySchema = z
  .object({
    name,
    categoryId: z.uuid().nullable(),
    baseUnit: z.enum(['g', 'ml']),
    densityGPerMl: density.nullable(),
    dietFlags,
    seasonMonths: seasonMonths.nullable(),
    referencePriceCentsPerK: centsPerK.nullable(),
    isBasic: z.boolean(),
    notes: z.string().trim().max(2000).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Mindestens ein Feld angeben.' });
export type UpdateFoodBody = z.input<typeof updateFoodBodySchema>;

export const listFoodsQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.uuid().optional(),
  incomplete: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListFoodsQuery = z.input<typeof listFoodsQuerySchema>;

export const searchFoodsQuerySchema = z.object({ q: z.string().trim().min(1).max(120) });

export const foodListItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  categoryId: z.uuid().nullable(),
  categoryName: z.string().nullable(),
  baseUnit: z.enum(['g', 'ml']),
  dietFlags: z.array(z.enum(DIET_FLAGS)),
  isBasic: z.boolean(),
  /** true = globaler Stammdatensatz, für Haushalte nur lesbar */
  isGlobal: z.boolean(),
  /** alle vier Pflichtnährwerte vorhanden */
  hasNutrients: z.boolean(),
  /** Referenzpreis oder mindestens ein erfasster Produktpreis */
  hasPrice: z.boolean(),
  incomplete: z.boolean(),
});
export type FoodListItem = z.infer<typeof foodListItemSchema>;

export const foodListResponseSchema = z.object({
  items: z.array(foodListItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type FoodListResponse = z.infer<typeof foodListResponseSchema>;

export const foodSearchHitSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  baseUnit: z.enum(['g', 'ml']),
  /** gesetzt, wenn der Treffer über einen Alias entstand */
  matchedAlias: z.string().nullable(),
});
export type FoodSearchHit = z.infer<typeof foodSearchHitSchema>;

export const nutrientsBodySchema = z.object({
  values: z.partialRecord(z.enum(NUTRIENT_CODES), z.number().min(0).max(100_000)),
});
export type NutrientsBody = z.infer<typeof nutrientsBodySchema>;

export const conversionsBodySchema = z.object({
  conversions: z
    .array(
      z.object({
        unit: z
          .enum(UNIT_CODES)
          .refine((u) => UNITS[u].kind !== 'fixed' || UNITS[u].dimension === 'count', {
            message: 'Feste Mengeneinheiten (g, kg, ml, l …) brauchen keine Umrechnung.',
          }),
        baseAmount: z.number().gt(0).max(1_000_000),
      }),
    )
    .max(UNIT_CODES.length)
    .refine((list) => new Set(list.map((c) => c.unit)).size === list.length, {
      message: 'Jede Einheit darf nur einmal vorkommen.',
    }),
});
export type ConversionsBody = z.infer<typeof conversionsBodySchema>;

export const aliasBodySchema = z.object({ alias: z.string().trim().min(1).max(120) });
