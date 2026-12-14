import { z } from 'zod';
import { NUTRIENT_CODES, PRICE_KINDS } from './domain.js';

/** EAN-8, UPC-A (12), EAN-13 und GTIN-14: nur Ziffern */
export const eanSchema = z
  .string()
  .trim()
  .regex(/^\d{8,14}$/, 'Ungültige EAN (8 bis 14 Ziffern).');

const packageSize = z.number().gt(0).max(1_000_000);
const nutrientValues = z.partialRecord(z.enum(NUTRIENT_CODES), z.number().min(0).max(100_000));

// ---- Händler

export const createStoreBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  chain: z.string().trim().min(1).max(60).nullable().optional(),
});
export type CreateStoreBody = z.input<typeof createStoreBodySchema>;

// ---- Produkte

export const createProductBodySchema = z.object({
  foodId: z.uuid(),
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().min(1).max(120).nullable().optional(),
  /** Packungsgröße in g bzw. ml (Bezugsgröße des Lebensmittels) */
  packageSize,
  ean: eanSchema.nullable().optional(),
  /** 'off': Daten stammen aus einer bestätigten Open-Food-Facts-Abfrage */
  source: z.enum(['manual', 'off']).default('manual'),
  /** Nährwerte pro 100 g bzw. 100 ml von der Verpackung bzw. aus Open Food Facts */
  nutrients: nutrientValues.optional(),
});
export type CreateProductBody = z.input<typeof createProductBodySchema>;

export const updateProductBodySchema = z
  .object({
    foodId: z.uuid(),
    name: z.string().trim().min(1).max(200),
    brand: z.string().trim().min(1).max(120).nullable(),
    packageSize,
    ean: eanSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Mindestens ein Feld angeben.' });
export type UpdateProductBody = z.input<typeof updateProductBodySchema>;

export const listProductsQuerySchema = z.object({
  foodId: z.uuid().optional(),
  q: z.string().trim().max(120).optional(),
});

// ---- Preise

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum als JJJJ-MM-TT angeben.');

export const createPriceBodySchema = z.object({
  /** Packungspreis in Cent */
  priceCents: z.number().int().min(0).max(100_000_000),
  /** Standard: Packungsgröße des Produkts. Abweichend angeben, wenn die Packung kleiner/größer wurde. */
  packageSize: packageSize.optional(),
  storeId: z.uuid().nullable().optional(),
  /** Standard: heute */
  observedOn: isoDate.optional(),
  kind: z.enum(PRICE_KINDS).default('purchase'),
  isOffer: z.boolean().default(false),
});
export type CreatePriceBody = z.input<typeof createPriceBodySchema>;

// ---- Abfrage bei einem Lebensmitteldaten-Anbieter (Open Food Facts)

/** Ergebnis einer Anbieterabfrage; wird nicht gespeichert, sondern dem Nutzer zur Bestätigung gezeigt. */
export const externalProductSchema = z.object({
  ean: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  /** in g bzw. ml; null, wenn der Anbieter keine auswertbare Größe liefert */
  packageSize: z.number().nullable(),
  packageUnit: z.enum(['g', 'ml']).nullable(),
  /** pro 100 g bzw. 100 ml */
  nutrients: nutrientValues,
  source: z.literal('off'),
  retrievedAt: z.string(),
});
export type ExternalProduct = z.infer<typeof externalProductSchema>;

export const lookupQuerySchema = z.object({ ean: eanSchema });
