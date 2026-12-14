import { describe, expect, it, vi } from 'vitest';
import {
  OpenFoodFactsProvider,
  mapProduct,
  parseQuantity,
} from '../src/modules/food-data/open-food-facts.js';
import { ProviderError } from '../src/modules/food-data/provider.js';

const NOW = new Date('2026-12-14T10:00:00Z');
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const QUARK = {
  code: '4000000000017',
  product_name: ' Magerquark ',
  brands: 'Milchwerk, Zweitmarke',
  quantity: '500 g',
  product_quantity: 500,
  product_quantity_unit: 'g',
  nutriments: {
    'energy-kcal_100g': 67,
    proteins_100g: 12,
    carbohydrates_100g: '4',
    fat_100g: 0.3,
    'saturated-fat_100g': 0.2,
    sugars_100g: 4,
    salt_100g: 0.1,
    fiber_100g: 0,
  },
};

function provider(fetchImpl: typeof fetch) {
  return new OpenFoodFactsProvider({
    fetch: fetchImpl,
    now: () => NOW,
    baseUrl: 'https://off.test/',
  });
}

describe('parseQuantity', () => {
  it.each([
    ['500 g', 500, 'g'],
    ['1,5 kg', 1500, 'g'],
    ['250ml', 250, 'ml'],
    ['1 L', 1000, 'ml'],
    ['33 cl', 330, 'ml'],
    ['250 mg', 0.25, 'g'],
  ])('%s', (text, size, unit) => {
    expect(parseQuantity(text)).toEqual({ size, unit });
  });

  it.each(['', 'Stück', '6 x 100 g', '0 g', 'ca. 500 g'])('„%s“ ist nicht auswertbar', (text) => {
    expect(parseQuantity(text)).toBeNull();
  });
});

describe('mapProduct', () => {
  it('übernimmt Name, erste Marke, Größe, Nährwerte und Abrufzeit', () => {
    expect(mapProduct(QUARK, NOW)).toEqual({
      ean: '4000000000017',
      name: 'Magerquark',
      brand: 'Milchwerk',
      packageSize: 500,
      packageUnit: 'g',
      nutrients: {
        energy_kcal: 67,
        protein: 12,
        carbs: 4,
        fat: 0.3,
        sat_fat: 0.2,
        fiber: 0,
        sugar: 4,
        salt: 0.1,
      },
      source: 'off',
      retrievedAt: '2026-12-14T10:00:00.000Z',
    });
  });

  it('lässt fehlende Nährwerte weg statt 0 zu erfinden', () => {
    const p = mapProduct({ code: '1', product_name: 'X', nutriments: { proteins_100g: 3 } }, NOW);
    expect(p?.nutrients).toEqual({ protein: 3 });
  });

  it('rechnet kJ in kcal um, wenn kcal fehlt', () => {
    const p = mapProduct({ code: '1', product_name: 'X', nutriments: { energy_100g: 418.4 } }, NOW);
    expect(p?.nutrients.energy_kcal).toBe(100);
  });

  it('nimmt die Größe aus „quantity“, wenn product_quantity fehlt, und rechnet Einheiten um', () => {
    const p = mapProduct({ code: '1', product_name: 'Saft', quantity: '1 l' }, NOW);
    expect(p).toMatchObject({ packageSize: 1000, packageUnit: 'ml', brand: null });
    const q = mapProduct(
      { code: '1', product_name: 'X', product_quantity: '2', product_quantity_unit: 'kg' },
      NOW,
    );
    expect(q).toMatchObject({ packageSize: 2000, packageUnit: 'g' });
  });

  it('ohne auswertbare Größe bleibt sie null', () => {
    expect(mapProduct({ code: '1', product_name: 'X', quantity: '6 Stück' }, NOW)).toMatchObject({
      packageSize: null,
      packageUnit: null,
    });
  });

  it('ignoriert negative und unlesbare Werte; ohne Namen oder Code gibt es kein Produkt', () => {
    const p = mapProduct(
      { code: '1', product_name: 'X', nutriments: { fat_100g: -2, proteins_100g: 'viel' } },
      NOW,
    );
    expect(p?.nutrients).toEqual({});
    expect(mapProduct({ code: '1' }, NOW)).toBeNull();
    expect(mapProduct({ product_name: 'X' }, NOW)).toBeNull();
    expect(mapProduct('kaputt', NOW)).toBeNull();
    expect(mapProduct(null, NOW)).toBeNull();
  });
});

describe('OpenFoodFactsProvider', () => {
  it('fragt die EAN mit eigenem User-Agent und Zeitlimit ab', async () => {
    const fetchMock = vi.fn(async () => json({ status: 1, product: QUARK }));
    const result = await provider(fetchMock as unknown as typeof fetch).getProductByBarcode(
      '4000000000017',
    );
    expect(result?.name).toBe('Magerquark');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/off\.test\/api\/v2\/product\/4000000000017\.json\?fields=/);
    expect(new Headers(init.headers).get('user-agent')).toBe('MyFood-SelfHosted/0.1');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('unbekannte EAN → null (Status 0 oder HTTP 404)', async () => {
    expect(
      await provider((async () => json({ status: 0 })) as typeof fetch).getProductByBarcode('1'),
    ).toBeNull();
    expect(
      await provider((async () => json({}, 404)) as typeof fetch).getProductByBarcode('1'),
    ).toBeNull();
  });

  it('Netzwerkfehler, Zeitüberschreitung, HTTP-Fehler und kaputtes JSON → ProviderError', async () => {
    const failing = (impl: () => Promise<Response>) =>
      provider(impl as typeof fetch).getProductByBarcode('1');
    await expect(
      failing(async () => {
        throw new TypeError('fetch failed');
      }),
    ).rejects.toBeInstanceOf(ProviderError);
    await expect(
      failing(async () => {
        throw new DOMException('timeout', 'TimeoutError');
      }),
    ).rejects.toBeInstanceOf(ProviderError);
    await expect(failing(async () => json({}, 503))).rejects.toBeInstanceOf(ProviderError);
    await expect(
      failing(async () => new Response('<html>', { status: 200 })),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it('Suche liefert nur verwertbare Produkte', async () => {
    const fetchMock = vi.fn(async () => json({ products: [QUARK, { code: '2' }, 'müll'] }));
    const hits = await provider(fetchMock as unknown as typeof fetch).searchProducts(
      'quark & mehr',
    );
    expect(hits.map((h) => h.ean)).toEqual(['4000000000017']);
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain('search_terms=quark+%26+mehr');
    expect(url).toContain('page_size=10');
  });

  it('Suche ohne products-Feld → leere Liste', async () => {
    expect(await provider((async () => json({})) as typeof fetch).searchProducts('x')).toEqual([]);
  });
});
