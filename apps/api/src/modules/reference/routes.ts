import { asc } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client.js';
import { foodCategories, nutrientDefinitions, recipeCategories } from '../../db/schema/index.js';

/** Stammdaten, die jedes Formular und jeder Filter braucht: Kategorien und Nährwertdefinitionen. */
export function registerReference(app: FastifyInstance, { db }: { db: Db }) {
  app.get('/api/v1/reference', async () => {
    const [food, recipe, nutrients] = await Promise.all([
      db
        .select({ id: foodCategories.id, name: foodCategories.name })
        .from(foodCategories)
        .orderBy(asc(foodCategories.sortOrder), asc(foodCategories.name)),
      db
        .select({ id: recipeCategories.id, name: recipeCategories.name })
        .from(recipeCategories)
        .orderBy(asc(recipeCategories.sortOrder), asc(recipeCategories.name)),
      db
        .select({
          code: nutrientDefinitions.code,
          name: nutrientDefinitions.name,
          unit: nutrientDefinitions.unit,
          required: nutrientDefinitions.required,
        })
        .from(nutrientDefinitions)
        .orderBy(asc(nutrientDefinitions.sortOrder)),
    ]);
    return { foodCategories: food, recipeCategories: recipe, nutrients };
  });
}
