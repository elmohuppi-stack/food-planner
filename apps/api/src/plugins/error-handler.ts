import type { FastifyInstance, FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { AppError } from '../errors.js';

const STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'RATE_LIMITED',
};

function send(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return reply
    .status(status)
    .send({ error: { code, message, ...(details !== undefined ? { details } : {}) } });
}

/** Alle Fehler verlassen die API im Format { error: { code, message, details? } }. */
export function registerErrorHandling(app: FastifyInstance) {
  app.setNotFoundHandler((req, reply) =>
    send(reply, 404, 'NOT_FOUND', `Route ${req.method} ${req.url.split('?')[0]} existiert nicht.`),
  );

  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof AppError)
      return send(reply, err.statusCode, err.code, err.message, err.details);

    if (err instanceof ZodError) {
      const details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
      return send(reply, 400, 'VALIDATION_ERROR', 'Die Eingabe ist ungültig.', details);
    }

    const status = (err as { statusCode?: unknown }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const raw = (err as { message?: unknown }).message;
      const message = typeof raw === 'string' ? raw : 'Ungültige Anfrage.';
      return send(reply, status, STATUS_CODES[status] ?? 'BAD_REQUEST', message);
    }

    req.log.error({ err }, 'Unbehandelter Fehler');
    return send(reply, 500, 'INTERNAL', 'Interner Fehler.');
  });
}
