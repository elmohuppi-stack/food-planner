import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { FoodDetail, FoodUsage, Price, Product, Store } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch, params }) =>
  guard(async () => {
    const [food, usage, products, stores] = await Promise.all([
      api.get<FoodDetail>(`/foods/${params.id}`, { fetch }),
      api.get<FoodUsage>(`/foods/${params.id}/usage`, { fetch }),
      api.get<Product[]>('/products', { fetch, params: { foodId: params.id } }),
      api.get<Store[]>('/stores', { fetch }),
    ]);
    const prices = await Promise.all(
      products.map((p) => api.get<Price[]>(`/products/${p.id}/prices`, { fetch })),
    );
    return {
      food,
      usage,
      stores,
      products: products.map((product, i) => ({ product, prices: prices[i] ?? [] })),
    };
  });
