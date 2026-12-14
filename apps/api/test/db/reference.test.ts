import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { seedReferenceData } from '../../src/db/seed.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { createUser } from '../../src/modules/auth/users.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
let app: FastifyInstance;

beforeEach(async () => {
  await db.execute(sql`truncate table households, foods cascade`);
  await seedReferenceData(db);
  app = await buildApp({
    config: loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrls().testUrl,
      SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
    }),
    db,
  });
});
afterEach(() => app.close());
afterAll(() => pg.end());

describe('GET /reference', () => {
  it('verlangt Anmeldung', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/reference' })).statusCode).toBe(401);
  });

  it('liefert Kategorien und Nährwertdefinitionen', async () => {
    await createUser(db, { email: 'a@example.test', password: 'correct horse battery' });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'a@example.test', password: 'correct horse battery' },
    });
    const cookie = login.cookies.find((c) => c.name === SESSION_COOKIE)!.value;
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/reference',
      cookies: { [SESSION_COOKIE]: cookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.foodCategories.length).toBeGreaterThan(5);
    expect(body.foodCategories[0]).toEqual({ id: expect.any(String), name: expect.any(String) });
    expect(body.recipeCategories.length).toBeGreaterThan(3);
    expect(body.nutrients.map((n: { code: string }) => n.code)).toEqual([
      'energy_kcal',
      'protein',
      'carbs',
      'fat',
      'sat_fat',
      'fiber',
      'sugar',
      'salt',
    ]);
    expect(body.nutrients[0]).toMatchObject({ unit: 'kcal', required: true });
  });
});
