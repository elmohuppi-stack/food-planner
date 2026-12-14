import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';

// Eine Datenbank, die es nicht gibt: Verbunden wird erst bei der ersten Abfrage.
const env = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/none',
  SESSION_SECRET: 'x'.repeat(32),
};

const open: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((close) => close()));
});

async function app() {
  const config = loadConfig(env);
  const { db, sql } = createDb(config.DATABASE_URL, { max: 1 });
  const instance = await buildApp({ config, db });
  open.push(
    () => instance.close(),
    () => sql.end({ timeout: 0 }),
  );
  return instance;
}

describe('Health', () => {
  it('GET /api/v1/health braucht keine Anmeldung und keine Datenbank', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('GET /api/v1/health/ready meldet 503 im Fehlerformat, wenn die Datenbank fehlt', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Datenbank nicht erreichbar.' },
    });
  });
});

describe('Fehlerformat', () => {
  it('unbekannte Route: 404 im einheitlichen Format', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/gibt-es-nicht?x=1' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route GET /api/v1/gibt-es-nicht existiert nicht.' },
    });
  });

  it('kaputtes JSON: 400 im einheitlichen Format', async () => {
    const res = await (
      await app()
    ).inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{kaputt',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('BAD_REQUEST');
  });
});

describe('Konfiguration', () => {
  it('verlangt DATABASE_URL und ein langes SESSION_SECRET', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x', SESSION_SECRET: 'kurz' })).toThrow(
      /SESSION_SECRET/,
    );
  });

  it('liest Listen und Schalter', () => {
    const c = loadConfig({
      ...env,
      TRUST_PROXY: 'true',
      ALLOWED_ORIGINS: 'https://a.example, https://b.example',
    });
    expect(c.TRUST_PROXY).toBe(true);
    expect(c.ALLOWED_ORIGINS).toEqual(['https://a.example', 'https://b.example']);
    expect(c.API_PORT).toBe(3000);
  });
});
