import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.js';
import { recipes } from '../../db/schema/index.js';
import { AppError, forbidden, notFound } from '../../errors.js';
import { ImageStore, InvalidImageError, MAX_UPLOAD_BYTES, processImage } from './images.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerUploads(
  app: FastifyInstance,
  { db, store }: { db: Db; store: ImageStore },
) {
  const hid = (req: FastifyRequest) => req.auth!.household.id;

  async function ownRecipe(req: FastifyRequest) {
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) throw notFound('Rezept');
    const [row] = await db
      .select({ id: recipes.id, imagePath: recipes.imagePath })
      .from(recipes)
      .where(and(eq(recipes.id, id), eq(recipes.householdId, hid(req))));
    if (!row) throw notFound('Rezept');
    return row;
  }

  // multipart/form-data mit genau einer Datei; ersetzt ein vorhandenes Bild
  app.post('/api/v1/recipes/:id/image', async (req, reply) => {
    if (req.auth!.user.role === 'viewer') throw forbidden('Betrachter dürfen nichts ändern.');
    const recipe = await ownRecipe(req);
    if (!req.isMultipart()) {
      throw new AppError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Das Bild muss als multipart/form-data kommen.',
      );
    }

    const file = await req.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
    if (!file) throw new AppError(400, 'VALIDATION_ERROR', 'Es wurde keine Datei gesendet.');
    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch {
      buffer = Buffer.alloc(0);
    }
    if (file.file.truncated) {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Das Bild ist größer als 10 MB.');
    }
    if (buffer.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Die Datei ist leer.');
    }

    let images;
    try {
      images = await processImage(buffer);
    } catch (err) {
      if (err instanceof InvalidImageError) {
        throw err.reason === 'UNSUPPORTED_TYPE'
          ? new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', err.message)
          : new AppError(400, 'INVALID_IMAGE', 'Die Bilddatei ist beschädigt oder nicht lesbar.');
      }
      throw err;
    }

    const base = await store.save(images);
    try {
      await db
        .update(recipes)
        .set({ imagePath: base, updatedAt: sql`now()` })
        .where(eq(recipes.id, recipe.id));
    } catch (err) {
      await store.remove(base);
      throw err;
    }
    if (recipe.imagePath) await store.remove(recipe.imagePath);
    return reply.status(200).send({ image: imageLinks(recipe.id, base) });
  });

  // Bilder sind privat: Auslieferung nur an angemeldete Mitglieder des Haushalts
  app.get('/api/v1/recipes/:id/image', async (req, reply) => {
    const recipe = await ownRecipe(req);
    if (!recipe.imagePath) throw notFound('Bild');
    const { size } = req.query as { size?: string };
    const variant = size === 'thumb' ? 'thumb' : 'full';
    const data = await store.read(recipe.imagePath, variant);
    if (!data) throw notFound('Bild');
    // Der Dateiname ändert sich bei jedem neuen Bild (?v=…), daher darf lange gecacht werden
    return reply
      .header('content-type', 'image/webp')
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('x-content-type-options', 'nosniff')
      .send(data);
  });

  app.delete('/api/v1/recipes/:id/image', async (req, reply) => {
    if (req.auth!.user.role === 'viewer') throw forbidden('Betrachter dürfen nichts ändern.');
    const recipe = await ownRecipe(req);
    if (recipe.imagePath) {
      await db
        .update(recipes)
        .set({ imagePath: null, updatedAt: sql`now()` })
        .where(eq(recipes.id, recipe.id));
      await store.remove(recipe.imagePath);
    }
    return reply.status(204).send();
  });
}

/** Adressen für das Frontend; `v` ändert sich mit jedem neuen Bild (Cache-Busting). */
export function imageLinks(recipeId: string, base: string | null) {
  if (!base) return null;
  const root = `/api/v1/recipes/${recipeId}/image`;
  return { url: `${root}?v=${base}`, thumbUrl: `${root}?size=thumb&v=${base}` };
}
