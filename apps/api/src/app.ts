import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { sql } from 'drizzle-orm';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { AppError } from './errors.js';
import { registerAuth } from './modules/auth/routes.js';
import { registerDashboard } from './modules/dashboard/routes.js';
import { registerExport } from './modules/export/routes.js';
import { registerFoods } from './modules/foods/routes.js';
import type { FoodDataProvider } from './modules/food-data/provider.js';
import { OpenFoodFactsProvider } from './modules/food-data/open-food-facts.js';
import { registerIngredients } from './modules/ingredients/routes.js';
import { ImageStore, MAX_UPLOAD_BYTES } from './modules/uploads/images.js';
import { registerReference } from './modules/reference/routes.js';
import { registerUploads } from './modules/uploads/routes.js';
import { registerRecipes } from './modules/recipes/routes.js';
import { registerProducts } from './modules/products/routes.js';
import { registerHousehold } from './modules/household/routes.js';
import { registerErrorHandling } from './plugins/error-handler.js';
import { registerOriginCheck } from './plugins/origin-check.js';

export interface AppDeps {
  config: Config;
  db: Db;
  /** Ablage für Rezeptbilder; Standard: UPLOAD_DIR, Tests übergeben einen Temp-Ordner */
  imageStore?: ImageStore;
  /** Quelle für EAN-Abfragen; Standard ist Open Food Facts, Tests übergeben eine Attrappe */
  foodData?: FoodDataProvider;
}

export async function buildApp({ config, db, foodData, imageStore }: AppDeps) {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL ?? (config.NODE_ENV === 'test' ? 'silent' : 'info'),
      // Keine Zugangsdaten in Logs
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1_048_576,
  });

  registerErrorHandling(app);
  await app.register(cookie);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () =>
      new AppError(429, 'RATE_LIMITED', 'Zu viele Anfragen. Bitte später erneut versuchen.'),
  });
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0 } });
  registerOriginCheck(app, config);
  registerAuth(app, { config, db });
  registerHousehold(app, { db });
  registerReference(app, { db });
  registerDashboard(app, { db });
  registerFoods(app, { db });
  registerRecipes(app, { db });
  registerIngredients(app, { db });
  registerExport(app, { db });
  registerUploads(app, { db, store: imageStore ?? new ImageStore(config.UPLOAD_DIR) });
  registerProducts(app, {
    db,
    foodData:
      foodData ??
      new OpenFoodFactsProvider({ baseUrl: config.OFF_BASE_URL, userAgent: config.OFF_USER_AGENT }),
  });

  app.get('/api/v1/health', { config: { public: true } }, async () => ({ status: 'ok' }));

  // Bereitschaft: prüft zusätzlich die Datenbankverbindung (für Docker-Healthchecks)
  app.get('/api/v1/health/ready', { config: { public: true } }, async (_req, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { status: 'ok', database: 'ok' };
    } catch {
      return reply
        .status(503)
        .send({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Datenbank nicht erreichbar.' } });
    }
  });

  return app;
}
