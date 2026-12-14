import { loginBodySchema, type MeResponse } from '@myfood/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { users } from '../../db/schema/index.js';
import { AppError } from '../../errors.js';
import { parse } from '../../plugins/validate.js';
import { verifyAgainstDummy, verifyPassword } from './password.js';
import {
  createSession,
  deleteExpiredSessions,
  deleteSessionByToken,
  findSession,
  type AuthContext,
} from './sessions.js';

export const SESSION_COOKIE = 'myfood_session';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
  interface FastifyContextConfig {
    /** true: Route ist ohne Anmeldung erreichbar */
    public?: boolean;
  }
}

export const toMe = (auth: AuthContext): MeResponse => ({
  user: auth.user,
  household: auth.household as MeResponse['household'],
});

function setSessionCookie(reply: FastifyReply, config: Config, token: string, expiresAt: Date) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function registerAuth(app: FastifyInstance, deps: { config: Config; db: Db }) {
  const { config, db } = deps;

  app.decorateRequest('auth', null);

  // Alle Routen sind geschützt, außer sie sind ausdrücklich mit config.public markiert.
  app.addHook('onRequest', async (req, reply) => {
    if (req.is404 || req.routeOptions.config?.public) return;
    const token = req.cookies[SESSION_COOKIE];
    const auth = token ? await findSession(db, token, config.SESSION_SECRET) : null;
    if (!auth) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      throw new AppError(401, 'UNAUTHENTICATED', 'Bitte anmelden.');
    }
    req.auth = auth;
  });

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        public: true,
        rateLimit: {
          max: config.LOGIN_RATE_LIMIT_MAX,
          timeWindow: config.LOGIN_RATE_LIMIT_WINDOW_SECONDS * 1000,
        },
      },
    },
    async (req, reply) => {
      const body = parse(loginBodySchema, req.body);
      const [user] = await db.select().from(users).where(eq(users.email, body.email));
      const valid = user ? await verifyPassword(user.passwordHash, body.password) : false;
      if (!user || !valid) {
        if (!user) await verifyAgainstDummy(body.password);
        throw new AppError(401, 'INVALID_CREDENTIALS', 'E-Mail-Adresse oder Passwort ist falsch.');
      }
      void deleteExpiredSessions(db).catch((err) =>
        req.log.warn({ err }, 'Aufräumen alter Sitzungen fehlgeschlagen'),
      );
      const { token, expiresAt } = await createSession(
        db,
        user.id,
        config.SESSION_SECRET,
        config.SESSION_TTL_DAYS,
      );
      setSessionCookie(reply, config, token, expiresAt);
      const auth = await findSession(db, token, config.SESSION_SECRET);
      return toMe(auth!);
    },
  );

  // Abmelden ist idempotent und braucht keine gültige Sitzung.
  app.post('/api/v1/auth/logout', { config: { public: true } }, async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await deleteSessionByToken(db, token, config.SESSION_SECRET);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.status(204).send();
  });

  app.get('/api/v1/auth/me', async (req) => toMe(req.auth!));
}
