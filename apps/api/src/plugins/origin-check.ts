import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { forbidden } from '../errors.js';

/** Vite-Entwicklungsserver (Proxy auf die API); nur außerhalb der Produktion erlaubt */
const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF-Schutz zusätzlich zu SameSite=Lax: Schreibende Anfragen mit Origin-Header müssen von
 * demselben Host oder einer erlaubten Origin kommen. Anfragen ohne Origin (Skripte, curl)
 * tragen kein Browser-Cookie fremder Seiten und bleiben erlaubt.
 */
export function registerOriginCheck(app: FastifyInstance, config: Config) {
  app.addHook('onRequest', async (req) => {
    if (SAFE_METHODS.has(req.method)) return;
    const origin = req.headers.origin;
    if (!origin) return;
    if (config.ALLOWED_ORIGINS.includes(origin)) return;
    if (config.NODE_ENV !== 'production' && DEV_ORIGINS.includes(origin)) return;
    try {
      if (new URL(origin).host === req.headers.host) return;
    } catch {
      // ungültige Origin: wird unten abgelehnt
    }
    throw forbidden('Anfrage von einer nicht erlaubten Herkunft.');
  });
}
