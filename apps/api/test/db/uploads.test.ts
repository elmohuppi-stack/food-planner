import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { seedReferenceData } from '../../src/db/seed.js';
import { SESSION_COOKIE } from '../../src/modules/auth/routes.js';
import { createUser } from '../../src/modules/auth/users.js';
import { ImageStore } from '../../src/modules/uploads/images.js';
import { openTestDb, testDatabaseUrls } from './test-db.js';

const { db, sql: pg } = openTestDb();
const PASSWORD = 'correct horse battery';

let app: FastifyInstance;
let dir = '';
const cookies: Record<string, { [SESSION_COOKIE]: string }> = {};

async function loginAs(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password: PASSWORD },
  });
  return { [SESSION_COOKIE]: res.cookies.find((c) => c.name === SESSION_COOKIE)!.value };
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'myfood-uploads-'));
  await db.execute(sql`truncate table households, foods cascade`);
  await seedReferenceData(db);
  app = await buildApp({
    config: loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrls().testUrl,
      SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
      LOGIN_RATE_LIMIT_MAX: '200',
    }),
    db,
    imageStore: new ImageStore(dir),
  });
  const owner = await createUser(db, { email: 'owner@example.test', password: PASSWORD });
  await createUser(db, {
    email: 'viewer@example.test',
    password: PASSWORD,
    householdId: owner.householdId,
    role: 'viewer',
  });
  await createUser(db, { email: 'fremd@example.test', password: PASSWORD });
  cookies.owner = await loginAs('owner@example.test');
  cookies.viewer = await loginAs('viewer@example.test');
  cookies.fremd = await loginAs('fremd@example.test');
});
afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});
afterAll(() => pg.end());

const files = () =>
  existsSync(join(dir, 'recipes')) ? readdirSync(join(dir, 'recipes')).sort() : [];

async function recipe(who = 'owner') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/recipes',
    cookies: cookies[who],
    payload: { name: 'Bildrezept', servings: 2 },
  });
  return res.json() as { id: string; image: unknown };
}

function multipart(data: Buffer, filename = 'foto.jpg', type = 'image/jpeg') {
  const boundary = '----myfoodtest';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, data, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

const upload = (id: string, data: Buffer, who = 'owner', name?: string, type?: string) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/recipes/${id}/image`,
    cookies: cookies[who],
    ...multipart(data, name, type),
  });

const jpeg = (w = 800, h = 600) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#c0392b' } })
    .jpeg()
    .toBuffer();

describe('Bild hochladen', () => {
  it('verkleinert auf 1600 px und 400 px, speichert als WebP und liefert Adressen', async () => {
    const r = await recipe();
    const res = await upload(r.id, await jpeg(3200, 2400));
    expect(res.statusCode).toBe(200);
    const { image } = res.json();
    expect(image.url).toMatch(new RegExp(`^/api/v1/recipes/${r.id}/image\\?v=[0-9a-f-]{36}$`));
    expect(image.thumbUrl).toContain('size=thumb');

    const full = await app.inject({ method: 'GET', url: image.url, cookies: cookies.owner });
    expect(full.statusCode).toBe(200);
    expect(full.headers['content-type']).toBe('image/webp');
    expect(full.headers['cache-control']).toContain('private');
    expect(full.headers['x-content-type-options']).toBe('nosniff');
    const fm = await sharp(full.rawPayload).metadata();
    expect(fm).toMatchObject({ format: 'webp', width: 1600, height: 1200 });

    const thumb = await app.inject({ method: 'GET', url: image.thumbUrl, cookies: cookies.owner });
    expect(await sharp(thumb.rawPayload).metadata()).toMatchObject({
      format: 'webp',
      width: 400,
      height: 300,
    });
    expect(files()).toHaveLength(2);
  });

  it('vergrößert kleine Bilder nicht', async () => {
    const r = await recipe();
    const res = await upload(r.id, await jpeg(300, 200));
    const full = await app.inject({
      method: 'GET',
      url: res.json().image.url,
      cookies: cookies.owner,
    });
    expect(await sharp(full.rawPayload).metadata()).toMatchObject({ width: 300, height: 200 });
  });

  it('akzeptiert PNG und WebP, entscheidet am Inhalt statt am Dateinamen', async () => {
    const r = await recipe();
    const png = await sharp({
      create: { width: 50, height: 50, channels: 4, background: '#00ff0080' },
    })
      .png()
      .toBuffer();
    expect((await upload(r.id, png, 'owner', 'x.txt', 'text/plain')).statusCode).toBe(200);
    const webp = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#00f' } })
      .webp()
      .toBuffer();
    expect((await upload(r.id, webp, 'owner', 'x.jpg', 'image/jpeg')).statusCode).toBe(200);
  });

  it('dreht nach EXIF und entfernt EXIF und GPS-Daten', async () => {
    const r = await recipe();
    const withExif = await sharp({
      create: { width: 200, height: 100, channels: 3, background: '#123456' },
    })
      .jpeg()
      .withMetadata({
        orientation: 6,
        exif: {
          IFD0: { Copyright: 'Geheim' },
          IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 30/1 0/1' },
        },
      })
      .toBuffer();
    const before = await sharp(withExif).metadata();
    expect(before.exif).toBeDefined();
    expect(before.orientation).toBe(6);

    const res = await upload(r.id, withExif);
    const full = await app.inject({
      method: 'GET',
      url: res.json().image.url,
      cookies: cookies.owner,
    });
    const after = await sharp(full.rawPayload).metadata();
    expect(after.exif).toBeUndefined();
    expect(after.orientation).toBeUndefined();
    expect([after.width, after.height]).toEqual([100, 200]);
    expect(full.rawPayload.toString('latin1')).not.toContain('Geheim');
  });

  it('lehnt andere Formate ab, auch bei lügendem Content-Type', async () => {
    const r = await recipe();
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } })
      .gif()
      .toBuffer();
    const res = await upload(r.id, gif, 'owner', 'x.jpg', 'image/jpeg');
    expect(res.statusCode).toBe(415);
    expect(res.json().error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
    );
    expect((await upload(r.id, svg, 'owner', 'x.png', 'image/png')).statusCode).toBe(415);
    expect(
      (await upload(r.id, Buffer.from('<?php echo 1;'), 'owner', 'x.jpg', 'image/jpeg')).statusCode,
    ).toBe(415);
    expect(files()).toEqual([]);
  });

  it('lehnt leere und beschädigte Dateien ab', async () => {
    const r = await recipe();
    expect((await upload(r.id, Buffer.alloc(0))).statusCode).toBe(400);
    const good = await jpeg();
    const broken = Buffer.concat([good.subarray(0, 200), Buffer.alloc(300, 0x41)]);
    const res = await upload(r.id, broken);
    expect([400, 415]).toContain(res.statusCode);
    expect(files()).toEqual([]);
  });

  it('lehnt Bilder über 10 MB ab', async () => {
    const r = await recipe();
    const big = Buffer.concat([await jpeg(), Buffer.alloc(10 * 1024 * 1024 + 1, 0)]);
    const res = await upload(r.id, big);
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(files()).toEqual([]);
  });

  it('lehnt Anfragen ohne Datei oder ohne multipart ab', async () => {
    const r = await recipe();
    const none = await app.inject({
      method: 'POST',
      url: `/api/v1/recipes/${r.id}/image`,
      cookies: cookies.owner,
      payload: { x: 1 },
    });
    expect(none.statusCode).toBe(415);
    const boundary = 'b';
    const empty = await app.inject({
      method: 'POST',
      url: `/api/v1/recipes/${r.id}/image`,
      cookies: cookies.owner,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: `--${boundary}--\r\n`,
    });
    expect(empty.statusCode).toBe(400);
  });

  it('ein neues Bild ersetzt das alte und räumt dessen Dateien auf', async () => {
    const r = await recipe();
    const a = (await upload(r.id, await jpeg())).json().image.url;
    const b = (await upload(r.id, await jpeg(900, 900))).json().image.url;
    expect(a).not.toBe(b);
    expect(files()).toHaveLength(2);
  });

  it('Löschen entfernt Bild und Dateien; zweites Löschen ist harmlos', async () => {
    const r = await recipe();
    await upload(r.id, await jpeg());
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/v1/recipes/${r.id}/image`,
      cookies: cookies.owner,
    });
    expect(del.statusCode).toBe(204);
    expect(files()).toEqual([]);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/v1/recipes/${r.id}/image`,
          cookies: cookies.owner,
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/recipes/${r.id}/image`,
          cookies: cookies.owner,
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('Bild ausliefern und Rechte', () => {
  it('Rezeptdetail und Liste nennen die Bildadressen (null ohne Bild)', async () => {
    const r = await recipe();
    const get = async (url: string) =>
      (await app.inject({ method: 'GET', url: `/api/v1${url}`, cookies: cookies.owner })).json();
    expect((await get(`/recipes/${r.id}`)).image).toBeNull();
    const { image } = (await upload(r.id, await jpeg())).json();
    expect((await get(`/recipes/${r.id}`)).image).toEqual(image);
    expect((await get('/recipes')).items[0].image).toEqual(image);
    expect(JSON.stringify(await get(`/recipes/${r.id}`))).not.toContain('imagePath');
  });

  it('Bilder sind privat: Anmeldung nötig, fremde Haushalte sehen nichts, Betrachter dürfen nur ansehen', async () => {
    const r = await recipe();
    await upload(r.id, await jpeg());
    const url = `/api/v1/recipes/${r.id}/image`;
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url, cookies: cookies.fremd })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url, cookies: cookies.viewer })).statusCode).toBe(
      200,
    );
    expect((await upload(r.id, await jpeg(), 'viewer')).statusCode).toBe(403);
    expect((await upload(r.id, await jpeg(), 'fremd')).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url, cookies: cookies.viewer })).statusCode).toBe(
      403,
    );
    expect((await app.inject({ method: 'DELETE', url, cookies: cookies.fremd })).statusCode).toBe(
      404,
    );
    expect(files()).toHaveLength(2);
  });

  it('Upload braucht Anmeldung und eine gültige Rezept-ID', async () => {
    const r = await recipe();
    const anon = await app.inject({
      method: 'POST',
      url: `/api/v1/recipes/${r.id}/image`,
      ...multipart(await jpeg()),
    });
    expect(anon.statusCode).toBe(401);
    expect((await upload('keine-uuid', await jpeg())).statusCode).toBe(404);
  });

  it('eine fehlende Datei auf der Platte ergibt 404 statt eines Fehlers', async () => {
    const r = await recipe();
    await upload(r.id, await jpeg());
    rmSync(join(dir, 'recipes'), { recursive: true, force: true });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/recipes/${r.id}/image`,
          cookies: cookies.owner,
        })
      ).statusCode,
    ).toBe(404);
  });
});
