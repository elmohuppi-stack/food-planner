import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { RecipeListResponse } from '$lib/api/types';
import { eurosToCents } from '$lib/format';
import { numberParam } from '$lib/url-state';
import { RECIPE_SORTS } from '@myfood/shared';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch, url }) =>
  guard(async () => {
    const p = url.searchParams;
    const sortParam = p.get('sort') ?? '';
    const sort = (RECIPE_SORTS as readonly string[]).includes(sortParam) ? sortParam : 'name';
    const dir = p.get('dir') === 'desc' ? 'desc' : p.get('dir') === 'asc' ? 'asc' : undefined;
    const page = Math.max(1, Number(p.get('seite')) || 1);
    const maxCost = p.get('kostenMax') ? eurosToCents(p.get('kostenMax')!) : null;

    const filters = {
      q: p.get('q') ?? '',
      category: p.get('kategorie') ?? '',
      tag: p.get('tag') ?? '',
      diet: p.get('ernaehrung') ?? '',
      strategy: p.get('strategie') ?? '',
      favorite: p.get('favorit') === '1',
      complete: p.get('vollstaendig') === '1',
      archived: p.get('archiv') === '1',
      costMax: p.get('kostenMax') ?? '',
      kcalMax: p.get('kcalMax') ?? '',
      proteinMin: p.get('eiweissMin') ?? '',
      timeMax: p.get('zeitMax') ?? '',
      sort,
      dir: dir ?? '',
      view: p.get('ansicht') === 'tabelle' ? 'tabelle' : 'karten',
      page,
    };

    const list = await api.get<RecipeListResponse>('/recipes', {
      fetch,
      params: {
        q: filters.q,
        category: filters.category,
        tag: filters.tag,
        diet: filters.diet,
        strategy: filters.strategy,
        favorite: filters.favorite ? 'true' : undefined,
        complete: filters.complete ? 'true' : undefined,
        archived: filters.archived ? 'true' : undefined,
        costPerServingMax: maxCost ?? undefined,
        kcalMax: numberParam(p, 'kcalMax'),
        proteinMin: numberParam(p, 'eiweissMin'),
        timeMax: numberParam(p, 'zeitMax'),
        sort,
        dir,
        page,
        pageSize: 24,
      },
    });
    return { list, filters };
  });
