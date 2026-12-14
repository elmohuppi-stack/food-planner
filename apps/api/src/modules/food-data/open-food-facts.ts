import type { ExternalProduct, NutrientCode } from '@myfood/shared';
import { ProviderError, type FoodDataProvider } from './provider.js';

export interface OpenFoodFactsOptions {
  baseUrl?: string;
  /** Generischer Projektname, keine persönlichen Angaben (OFF-Richtlinie verlangt einen erkennbaren User-Agent) */
  userAgent?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => Date;
}

const FIELDS =
  'code,product_name,brands,quantity,product_quantity,product_quantity_unit,nutriments';

/** OFF-Schlüssel (pro 100 g/ml) → unsere Nährwertcodes */
const NUTRIENT_KEYS: ReadonlyArray<[NutrientCode, string]> = [
  ['protein', 'proteins_100g'],
  ['carbs', 'carbohydrates_100g'],
  ['fat', 'fat_100g'],
  ['sat_fat', 'saturated-fat_100g'],
  ['fiber', 'fiber_100g'],
  ['sugar', 'sugars_100g'],
  ['salt', 'salt_100g'],
];

const KJ_PER_KCAL = 4.184;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};
const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

/** „500 g“, „1,5 kg“, „250ml“, „1 l“ → Menge in g bzw. ml; sonst null */
export function parseQuantity(text: string): { size: number; unit: 'g' | 'ml' } | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|l|cl|ml)\b/i.exec(text);
  if (!m) return null;
  return toBase(Number(m[1]!.replace(',', '.')), m[2]!.toLowerCase());
}

function toBase(value: number, unit: string): { size: number; unit: 'g' | 'ml' } | null {
  const table: Record<string, ['g' | 'ml', number]> = {
    mg: ['g', 0.001],
    g: ['g', 1],
    kg: ['g', 1000],
    ml: ['ml', 1],
    cl: ['ml', 10],
    l: ['ml', 1000],
  };
  const t = table[unit];
  if (!t || !(value > 0)) return null;
  return { size: Math.round(value * t[1] * 1000) / 1000, unit: t[0] };
}

/** Wandelt ein OFF-Produkt in unser Format um; null, wenn Name oder Code fehlen. */
export function mapProduct(raw: unknown, retrievedAt: Date): ExternalProduct | null {
  if (!isObject(raw)) return null;
  const ean = str(raw.code);
  const name = str(raw.product_name);
  if (!ean || !name) return null;

  let pack: { size: number; unit: 'g' | 'ml' } | null = null;
  const pq = num(raw.product_quantity);
  const pqUnit = str(raw.product_quantity_unit)?.toLowerCase();
  if (pq !== null) pack = toBase(pq, pqUnit ?? 'g');
  if (!pack && str(raw.quantity)) pack = parseQuantity(str(raw.quantity)!);

  const nutrients: ExternalProduct['nutrients'] = {};
  const n = isObject(raw.nutriments) ? raw.nutriments : {};
  const kcal = num(n['energy-kcal_100g']);
  const kj = num(n['energy_100g']);
  if (kcal !== null) nutrients.energy_kcal = kcal;
  else if (kj !== null) nutrients.energy_kcal = Math.round((kj / KJ_PER_KCAL) * 10) / 10;
  for (const [code, key] of NUTRIENT_KEYS) {
    const v = num(n[key]);
    if (v !== null) nutrients[code] = v;
  }

  return {
    ean,
    name,
    brand: str(raw.brands)?.split(',')[0]?.trim() || null,
    packageSize: pack?.size ?? null,
    packageUnit: pack?.unit ?? null,
    nutrients,
    source: 'off',
    retrievedAt: retrievedAt.toISOString(),
  };
}

export class OpenFoodFactsProvider implements FoodDataProvider {
  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;

  constructor(options: OpenFoodFactsOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'https://world.openfoodfacts.org').replace(/\/+$/, '');
    this.userAgent = options.userAgent ?? 'MyFood-SelfHosted/0.1';
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.fetchImpl = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  private async getJson(path: string): Promise<{ status: number; body: unknown }> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        headers: { 'user-agent': this.userAgent, accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new ProviderError('Open Food Facts ist nicht erreichbar.', { cause });
    }
    if (res.status === 404) return { status: 404, body: null };
    if (!res.ok) throw new ProviderError(`Open Food Facts antwortete mit ${res.status}.`);
    try {
      return { status: res.status, body: await res.json() };
    } catch (cause) {
      throw new ProviderError('Open Food Facts lieferte keine lesbare Antwort.', { cause });
    }
  }

  async getProductByBarcode(ean: string): Promise<ExternalProduct | null> {
    const { body } = await this.getJson(
      `/api/v2/product/${encodeURIComponent(ean)}.json?fields=${FIELDS}`,
    );
    if (!isObject(body) || body.status !== 1) return null;
    return mapProduct(body.product, this.now());
  }

  async searchProducts(query: string): Promise<ExternalProduct[]> {
    const params = new URLSearchParams({
      search_terms: query,
      search_simple: '1',
      action: 'process',
      json: '1',
      page_size: '10',
      fields: FIELDS,
    });
    const { body } = await this.getJson(`/cgi/search.pl?${params}`);
    if (!isObject(body) || !Array.isArray(body.products)) return [];
    const at = this.now();
    return body.products.flatMap((p) => mapProduct(p, at) ?? []);
  }
}
