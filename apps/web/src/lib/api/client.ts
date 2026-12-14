/** Dünner, typisierter Fetch-Client für die MyFood-API (`/api/v1`). */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Feldfehler aus VALIDATION_ERROR: { "name": "Pflichtfeld", … } */
  get fieldErrors(): Record<string, string> {
    if (this.code !== 'VALIDATION_ERROR' || !Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as Array<{ path?: string; message?: string }>) {
      if (d.path && d.message && !(d.path in out)) out[d.path] = d.message;
    }
    return out;
  }
}

export type Params = Record<string, string | number | boolean | null | undefined>;

interface Options {
  params?: Params;
  body?: unknown;
  /** SvelteKit-`fetch` aus `load`-Funktionen (Cookies, relative URLs) */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

const BASE = '/api/v1';
let onUnauthorized: (() => void) | null = null;

/** Wird bei abgelaufener Sitzung aufgerufen (außer beim Login selbst). */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

export function buildUrl(path: string, params?: Params): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    query.set(key, String(value));
  }
  const qs = query.toString();
  return `${BASE}${path}${qs ? `?${qs}` : ''}`;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string; details?: unknown };
    };
    if (body?.error) {
      return new ApiError(
        res.status,
        body.error.code ?? 'ERROR',
        body.error.message ?? 'Unbekannter Fehler.',
        body.error.details,
      );
    }
  } catch {
    // keine JSON-Antwort, z. B. Fehlerseite eines Proxys
  }
  return new ApiError(res.status, 'HTTP_ERROR', `Der Server antwortete mit Status ${res.status}.`);
}

async function request<T>(method: string, path: string, opts: Options = {}): Promise<T> {
  const doFetch = opts.fetch ?? fetch;
  const hasJson = opts.body !== undefined && !(opts.body instanceof FormData);
  let res: Response;
  try {
    res = await doFetch(buildUrl(path, opts.params), {
      method,
      headers: hasJson ? { 'content-type': 'application/json' } : undefined,
      body: hasJson ? JSON.stringify(opts.body) : (opts.body as FormData | undefined),
      credentials: 'same-origin',
      signal: opts.signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'NETWORK', 'Keine Verbindung zum Server. Prüfe deine Verbindung.');
  }
  if (!res.ok) {
    const err = await parseError(res);
    if (err.status === 401 && !path.startsWith('/auth/login')) onUnauthorized?.();
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string, opts?: Omit<Options, 'body'>) => request<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: Omit<Options, 'body'>) =>
    request<T>('POST', path, { ...opts, body: body ?? {} }),
  put: <T>(path: string, body: unknown, opts?: Omit<Options, 'body'>) =>
    request<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body: unknown, opts?: Omit<Options, 'body'>) =>
    request<T>('PATCH', path, { ...opts, body }),
  delete: <T = void>(path: string, opts?: Omit<Options, 'body'>) =>
    request<T>('DELETE', path, opts),
  /** Datei hochladen (multipart/form-data, Feld „file“) */
  upload: <T>(path: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<T>('POST', path, { body: form });
  },
};

/** Fehlertext für Anzeige; unbekannte Fehler bekommen eine neutrale Meldung. */
export function messageOf(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return 'Etwas ist schiefgelaufen. Bitte versuche es erneut.';
}
