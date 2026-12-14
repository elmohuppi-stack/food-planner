import type { Db } from './client.js';
import {
  foodCategories,
  nutrientDefinitions,
  nutritionSources,
  recipeCategories,
} from './schema/index.js';

/** Kategorien aus SDD Kap. 5.1 */
export const RECIPE_CATEGORY_NAMES = [
  'Frühstück',
  'Mittagessen',
  'Abendessen',
  'Suppen und Eintöpfe',
  'Fleischgerichte',
  'Fischgerichte',
  'Vegetarische Gerichte',
  'Beilagen',
  'Salate',
  'Snacks',
  'Desserts',
  'Backen',
] as const;

export const FOOD_CATEGORY_NAMES = [
  'Gemüse',
  'Obst',
  'Getreide und Teigwaren',
  'Milchprodukte',
  'Fleisch',
  'Fisch',
  'Hülsenfrüchte',
  'Öle und Fette',
  'Gewürze und Kräuter',
  'Backzutaten',
  'Getränke',
  'Sonstiges',
] as const;

/** Nährwerte nach SDD Kap. 7.1; die ersten vier sind Pflichtwerte. */
export const NUTRIENT_DEFINITIONS = [
  { code: 'energy_kcal', name: 'Kalorien', unit: 'kcal', required: true },
  { code: 'protein', name: 'Eiweiß', unit: 'g', required: true },
  { code: 'carbs', name: 'Kohlenhydrate', unit: 'g', required: true },
  { code: 'fat', name: 'Fett', unit: 'g', required: true },
  { code: 'sat_fat', name: 'Gesättigte Fettsäuren', unit: 'g', required: false },
  { code: 'fiber', name: 'Ballaststoffe', unit: 'g', required: false },
  { code: 'sugar', name: 'Zucker', unit: 'g', required: false },
  { code: 'salt', name: 'Salz', unit: 'g', required: false },
] as const;

/** Niedriger Rang = vertrauenswürdiger. Lizenzangaben vor Produktivbetrieb prüfen (SDD Kap. 16). */
export const NUTRITION_SOURCES = [
  { code: 'manual', name: 'Manuell korrigiert', license: null, url: null, qualityRank: 10 },
  { code: 'label', name: 'Verpackungsangabe', license: null, url: null, qualityRank: 20 },
  {
    code: 'bls_4_0',
    name: 'Bundeslebensmittelschlüssel 4.0',
    license: 'zu prüfen',
    url: 'https://www.blsdb.de',
    qualityRank: 30,
  },
  {
    code: 'starter',
    name: 'Startliste (gerundete Richtwerte)',
    license: 'eigene Zusammenstellung, keine Datenbank-Übernahme',
    url: null,
    qualityRank: 35,
  },
  {
    code: 'off',
    name: 'Open Food Facts',
    license: 'ODbL 1.0',
    url: 'https://world.openfoodfacts.org',
    qualityRank: 40,
  },
] as const;

/**
 * Legt die Stammdaten an, die die Anwendung immer braucht. Idempotent: mehrfaches
 * Ausführen ändert nichts und überschreibt keine manuellen Anpassungen.
 */
export async function seedReferenceData(db: Db): Promise<void> {
  await db
    .insert(recipeCategories)
    .values(RECIPE_CATEGORY_NAMES.map((name, i) => ({ name, sortOrder: i })))
    .onConflictDoNothing();
  await db
    .insert(foodCategories)
    .values(FOOD_CATEGORY_NAMES.map((name, i) => ({ name, sortOrder: i })))
    .onConflictDoNothing();
  await db
    .insert(nutrientDefinitions)
    .values(NUTRIENT_DEFINITIONS.map((n, i) => ({ ...n, sortOrder: i })))
    .onConflictDoNothing();
  await db
    .insert(nutritionSources)
    .values(NUTRITION_SOURCES.map((s) => ({ ...s })))
    .onConflictDoNothing({ target: nutritionSources.code });
}
