import { z } from 'zod';
import { COST_STRATEGIES, DIET_FLAGS } from './domain.js';
import { UNIT_CODES } from './units.js';

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .regex(/^https?:\/\/[^\s/$.?#][^\s]*$/i, 'Nur http- oder https-Adressen sind erlaubt.');

export const recipeIngredientInputSchema = z.object({
  /** Originaleingabe, z. B. „2 EL Olivenöl“ */
  rawText: z.string().trim().min(1).max(300),
  groupLabel: z.string().trim().min(1).max(100).nullable().optional(),
  /** null/fehlt = noch keinem Lebensmittel zugeordnet */
  foodId: z.uuid().nullable().optional(),
  /** null/fehlt = „nach Geschmack“ */
  amount: z.number().min(0).max(10_000_000).nullable().optional(),
  unit: z.enum(UNIT_CODES).nullable().optional(),
  preparation: z.string().trim().min(1).max(200).nullable().optional(),
  optional: z.boolean().default(false),
});
export type RecipeIngredientInput = z.input<typeof recipeIngredientInputSchema>;

/** Body für POST /recipes und PUT /recipes/:id (PUT ersetzt Zutaten, Schritte, Kategorien und Tags vollständig). */
export const recipeBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  /** Standardportionen, für die die Zutatenmengen geschrieben sind */
  servings: z.number().gt(0).max(999),
  prepMinutes: z.number().int().min(0).max(10_000).nullable().optional(),
  totalMinutes: z.number().int().min(0).max(10_000).nullable().optional(),
  difficulty: z.number().int().min(1).max(3).nullable().optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  isFavorite: z.boolean().default(false),
  notes: z.string().trim().max(5000).nullable().optional(),
  sourceUrl: httpUrl.nullable().optional(),
  categoryIds: z.array(z.uuid()).max(12).default([]),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  ingredients: z.array(recipeIngredientInputSchema).max(200).default([]),
  steps: z.array(z.string().trim().min(1).max(5000)).max(100).default([]),
});
export type RecipeBody = z.input<typeof recipeBodySchema>;

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const num = z.coerce.number().min(0).max(10_000_000);

export const RECIPE_SORTS = [
  'name',
  'costPerServing',
  'kcal',
  'protein',
  'time',
  'proteinPerEuro',
  'lastCooked',
] as const;

/** Filter für GET /recipes. Geldbeträge in Cent, Nährwerte pro Standardportion. */
export const listRecipesQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.uuid().optional(),
  tag: z.string().trim().max(40).optional(),
  favorite: bool.optional(),
  diet: z.enum(DIET_FLAGS).optional(),
  strategy: z.enum(COST_STRATEGIES).optional(),
  costPerServingMax: num.optional(),
  costTotalMax: num.optional(),
  kcalMin: num.optional(),
  kcalMax: num.optional(),
  proteinMin: num.optional(),
  carbsMax: num.optional(),
  fatMax: num.optional(),
  fiberMin: num.optional(),
  timeMax: num.optional(),
  /** true = nur Rezepte mit vollständig berechneten Kosten und Pflichtnährwerten */
  complete: bool.optional(),
  /** true = auch archivierte Rezepte */
  archived: bool.optional(),
  sort: z.enum(RECIPE_SORTS).default('name'),
  dir: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListRecipesQuery = z.input<typeof listRecipesQuerySchema>;

/** Body für POST /recipes/preview: Live-Kennzahlen eines noch nicht gespeicherten Rezepts. */
export const previewBodySchema = z.object({
  servings: z.number().gt(0).max(999),
  strategy: z.enum(COST_STRATEGIES).optional(),
  ingredients: z.array(recipeIngredientInputSchema).max(200).default([]),
});
export type PreviewBody = z.input<typeof previewBodySchema>;

export const calculateQuerySchema = z.object({
  /** Zielportionen als Zahl oder „household“ (= Summe der Portionsfaktoren aktiver Mitglieder) */
  servings: z.union([z.literal('household'), z.coerce.number().gt(0).max(999)]).optional(),
  strategy: z.enum(COST_STRATEGIES).optional(),
  perMember: bool.optional(),
});

export const recipeDetailQuerySchema = z.object({ strategy: z.enum(COST_STRATEGIES).optional() });

export const cookedBodySchema = z.object({
  cookedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum als JJJJ-MM-TT angeben.')
    .optional(),
  servings: z.number().gt(0).max(999).optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});

export const compareQuerySchema = z.object({
  ids: z
    .string()
    .transform((s) =>
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.uuid()).min(2, 'Mindestens zwei Rezepte angeben.').max(6)),
  strategy: z.enum(COST_STRATEGIES).optional(),
});

// ---- Zutaten-Parser

export const parseIngredientsBodySchema = z.object({
  lines: z.array(z.string().max(500)).min(1).max(200),
});
export type ParseIngredientsBody = z.input<typeof parseIngredientsBodySchema>;

export const learnAliasBodySchema = z.object({
  /** Text, wie er im Rezept stand („Hühnerbrust“) */
  term: z.string().trim().min(1).max(120),
  /** vom Nutzer bestätigtes Lebensmittel */
  foodId: z.uuid(),
});
