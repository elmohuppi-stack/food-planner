import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { Household, Store } from '$lib/api/types';
import type { Member } from '@myfood/shared';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch }) =>
  guard(async () => {
    const [household, members, stores] = await Promise.all([
      api.get<Household>('/household', { fetch }),
      api.get<{ members: Member[]; totalPortions: number }>('/household/members', { fetch }),
      api.get<Store[]>('/stores', { fetch }),
    ]);
    return { household, members: members.members, totalPortions: members.totalPortions, stores };
  });
