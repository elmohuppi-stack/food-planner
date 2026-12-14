import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { RecipeDetail } from '$lib/api/types';
import type { Member } from '@myfood/shared';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch, params }) =>
  guard(async () => {
    const [recipe, household] = await Promise.all([
      api.get<RecipeDetail>(`/recipes/${params.id}`, { fetch }),
      api.get<{ members: Member[]; totalPortions: number }>('/household/members', { fetch }),
    ]);
    return { recipe, members: household.members };
  });
