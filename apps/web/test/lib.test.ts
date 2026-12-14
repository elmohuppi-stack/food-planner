import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, buildUrl, messageOf, setUnauthorizedHandler } from '../src/lib/api/client';
import {
  date,
  eurosToCents,
  euro,
  fixed,
  inputNumber,
  minutes,
  parseNumber,
  prettyIssue,
  qty,
  withUnit,
} from '../src/lib/format';
import { safeNext } from '../src/lib/safe-next';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
});

describe('buildUrl', () => {
  it('hängt nur gesetzte Parameter an', () => {
    expect(
      buildUrl('/recipes', { q: 'Quark', page: 2, empty: '', none: null, off: undefined }),
    ).toBe('/api/v1/recipes?q=Quark&page=2');
    expect(buildUrl('/foods')).toBe('/api/v1/foods');
  });
  it('kodiert Sonderzeichen', () => {
    expect(buildUrl('/foods', { q: 'Käse & Brot' })).toBe('/api/v1/foods?q=K%C3%A4se+%26+Brot');
  });
});

describe('api', () => {
  it('liest JSON und schickt Body als JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
    expect(await api.post('/x', { a: 1 }, { fetch: fetchMock })).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/x');
    expect(init).toMatchObject({ method: 'POST', body: '{"a":1}' });
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
  });

  it('204 ergibt undefined', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    expect(await api.delete('/x', { fetch: fetchMock })).toBeUndefined();
  });

  it('übersetzt das Fehlerformat der API in ApiError', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Ungültige Eingabe.',
          details: [
            { path: 'name', message: 'Pflichtfeld' },
            { path: 'name', message: 'zweiter' },
            { path: 'servings', message: 'Zu klein' },
          ],
        },
      }),
    );
    const err = await api.get('/x', { fetch: fetchMock }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect((err as ApiError).fieldErrors).toEqual({ name: 'Pflichtfeld', servings: 'Zu klein' });
    expect(messageOf(err)).toBe('Ungültige Eingabe.');
  });

  it('behandelt Nicht-JSON-Fehler und Netzwerkfehler', async () => {
    const html = vi.fn().mockResolvedValue(new Response('<html>', { status: 502 }));
    expect(await api.get('/x', { fetch: html }).catch((e: unknown) => e)).toMatchObject({
      status: 502,
      code: 'HTTP_ERROR',
    });
    const down = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    expect(await api.get('/x', { fetch: down }).catch((e: unknown) => e)).toMatchObject({
      status: 0,
      code: 'NETWORK',
    });
    expect(messageOf(new Error('intern'))).toMatch(/schiefgelaufen/);
  });

  it('meldet 401 an den Handler, aber nicht beim Login', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }));
    await api.get('/recipes', { fetch: fetchMock }).catch(() => undefined);
    expect(handler).toHaveBeenCalledTimes(1);
    await api.post('/auth/login', {}, { fetch: fetchMock }).catch(() => undefined);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('Formatierung', () => {
  it('Geld, Zahlen und Einheiten deutsch', () => {
    expect(euro('129')).toBe('1,29 €');
    expect(euro('129', false)).toBe('≥ 1,29 €');
    expect(euro(null)).toBe('–');
    expect(qty('1234.5')).toBe('1.234,5');
    expect(qty(undefined)).toBe('–');
    expect(fixed('3.456', 2)).toBe('3,46');
    expect(withUnit('520', 'kcal')).toBe('520 kcal');
    expect(withUnit('520', 'kcal', false)).toBe('≥ 520 kcal');
    expect(withUnit(null, 'kcal')).toBe('–');
  });
  it('Datum und Dauer', () => {
    expect(date('2026-12-01')).toBe('01.12.2026');
    expect(date('2026-12-01T23:30:00Z')).toBe('01.12.2026');
    expect(date(null)).toBe('–');
    expect(minutes(45)).toBe('45 min');
    expect(minutes(60)).toBe('1 Std.');
    expect(minutes(75)).toBe('1 Std. 15 min');
    expect(minutes(null)).toBe('–');
  });
});

describe('safeNext', () => {
  it('erlaubt nur Pfade innerhalb der App', () => {
    expect(safeNext('/rezepte?q=a')).toBe('/rezepte?q=a');
    for (const bad of [
      null,
      undefined,
      '',
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      'rezepte',
    ]) {
      expect(safeNext(bad), String(bad)).toBe('/');
    }
  });
});

describe('Zahleneingabe', () => {
  it('liest deutsche und englische Schreibweise', () => {
    expect(parseNumber('1,5')).toBe(1.5);
    expect(parseNumber('1.5')).toBe(1.5);
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber(' 12 ')).toBe(12);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('1,2,3')).toBeNull();
  });
  it('rechnet Euro in Cent', () => {
    expect(eurosToCents('1,29')).toBe(129);
    expect(eurosToCents('0,1')).toBe(10);
    expect(eurosToCents('19,99')).toBe(1999);
    expect(eurosToCents('-1')).toBeNull();
    expect(eurosToCents('x')).toBeNull();
  });
  it('formatiert Eingabewerte', () => {
    expect(inputNumber(1.5)).toBe('1,5');
    expect(inputNumber('250')).toBe('250');
    expect(inputNumber(null)).toBe('');
  });
});

describe('prettyIssue', () => {
  it('ersetzt Nährwert-Codes durch deutsche Namen', () => {
    expect(prettyIssue('Bei „Quark“ fehlt der Nährwert sat_fat.')).toBe(
      'Bei „Quark“ fehlt der Nährwert gesättigte Fettsäuren.',
    );
    expect(prettyIssue('fat und fiber')).toBe('Fett und Ballaststoffe');
    expect(prettyIssue('Fettreich bleibt')).toBe('Fettreich bleibt');
  });
});
