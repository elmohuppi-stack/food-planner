import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { CostStrategy, RecipeMetrics } from '$lib/api/types';
import { COST_STRATEGIES } from '@myfood/shared';
import type { PageLoad } from './$types';

export interface CompareItem {
  id: string;
  name: string;
  servings: number;
  totalMinutes: number | null;
  archived: boolean;
  metrics: RecipeMetrics | null;
}

export const load: PageLoad = ({ fetch, url }) =>
  guard(async () => {
    const ids = [
      ...new Set(
        (url.searchParams.get('ids') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ].slice(0, 4);
    const s = url.searchParams.get('strategie') ?? '';
    const strategy = (COST_STRATEGIES as readonly string[]).includes(s)
      ? (s as CostStrategy)
      : undefined;
    if (ids.length < 2) return { ids, compare: null };
    const compare = await api.get<{ strategy: CostStrategy; items: CompareItem[] }>(
      '/recipes/compare',
      {
        fetch,
        params: { ids: ids.join(','), strategy },
      },
    );
    return { ids, compare };
  });
