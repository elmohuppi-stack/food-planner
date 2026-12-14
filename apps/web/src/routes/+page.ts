import { api } from '$lib/api/client';
import { guard } from '$lib/api/guard';
import type { DashboardData } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch }) =>
  guard(async () => ({ dashboard: await api.get<DashboardData>('/dashboard', { fetch }) }));
