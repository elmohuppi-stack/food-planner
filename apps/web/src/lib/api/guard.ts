import { error } from '@sveltejs/kit';
import { ApiError } from './client';

/** Für `load`-Funktionen: API-Fehler werden zu SvelteKit-Fehlerseiten (404 bleibt 404). */
export async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ApiError) {
      error(err.status >= 400 && err.status < 600 ? err.status : 502, err.message);
    }
    throw err;
  }
}
