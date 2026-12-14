import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { FoodListResponse } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch, url }) =>
  guard(async () => {
    const q = url.searchParams.get('q') ?? '';
    const category = url.searchParams.get('kategorie') ?? '';
    const incomplete = url.searchParams.get('unvollstaendig') === '1';
    const page = Math.max(1, Number(url.searchParams.get('seite')) || 1);
    const list = await api.get<FoodListResponse>('/foods', {
      fetch,
      params: { q, category, incomplete: incomplete ? 'true' : undefined, page, pageSize: 50 },
    });
    return { list, filters: { q, category, incomplete, page } };
  });
