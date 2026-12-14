import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { sql } from 'drizzle-orm';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { AppError } from './errors.js';
import { registerAuth } from './modules/auth/routes.js';
import { registerFoods } from './modules/foods/routes.js';
import { registerHousehold } from './modules/household/routes.js';
import { registerErrorHandling } from './plugins/error-handler.js';
import { registerOriginCheck } from './plugins/origin-check.js';

export interface AppDeps {
  config: Config;
  db: Db;
}

export async function buildApp({ config, db }: AppDeps) {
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
  registerOriginCheck(app, config);
  registerAuth(app, { config, db });
  registerHousehold(app, { db });
  registerFoods(app, { db });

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
