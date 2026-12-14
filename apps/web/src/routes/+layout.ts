import { error, redirect } from '@sveltejs/kit';
import type { MeResponse } from '@myfood/shared';
import { api } from '$lib/api/client';
import type { ReferenceData } from '$lib/api/types';
import { safeNext } from '$lib/safe-next';
import type { LayoutLoad } from './$types';

/** Ohne Anmeldung erreichbare Seiten (Datenschutz muss immer lesbar sein) */
const PUBLIC_PATHS = ['/login', '/datenschutz'];

export const ssr = false;
export const prerender = false;

/** Lädt den angemeldeten Benutzer; ohne Sitzung geht es zur Anmeldung (mit Rückkehr-Adresse). */
export const load: LayoutLoad = async ({ fetch, url }) => {
  let res: Response;
  try {
    res = await fetch('/api/v1/auth/me');
  } catch {
    error(503, 'Der Server ist nicht erreichbar.');
  }
  if (res.ok) {
    const me = (await res.json()) as MeResponse;
    if (url.pathname === '/login') redirect(307, safeNext(url.searchParams.get('next')));
    const reference = await api.get<ReferenceData>('/reference', { fetch });
    return { me, reference };
  }
  if (res.status === 401) {
    if (!PUBLIC_PATHS.includes(url.pathname)) {
      redirect(307, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
    }
    return { me: null, reference: null };
  }
  error(res.status, 'Der Server meldet einen Fehler.');
};
