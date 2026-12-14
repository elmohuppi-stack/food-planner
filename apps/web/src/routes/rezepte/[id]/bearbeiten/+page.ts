import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { RecipeDetail } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch, params }) =>
  guard(async () => ({ recipe: await api.get<RecipeDetail>(`/recipes/${params.id}`, { fetch }) }));
