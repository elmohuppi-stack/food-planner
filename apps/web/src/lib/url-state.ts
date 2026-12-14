export type ParamValue = string | number | boolean | null | undefined;

/**
 * Baut aus einer bestehenden Query-Zeichenkette und Änderungen eine neue.
 * Leere Werte (null, undefined, '', false) entfernen den Parameter, true wird zu „1“.
 * Außer bei einer Änderung von `seite` springt die Liste zurück auf Seite 1.
 */
export function withParams(search: string, patch: Record<string, ParamValue>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined || value === '' || value === false) {
      params.delete(key);
    } else {
      params.set(key, value === true ? '1' : String(value));
    }
  }
  if (!('seite' in patch)) params.delete('seite');
  if (params.get('seite') === '1') params.delete('seite');
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

/** Zahl aus der Adresse; leer oder ungültig → undefined. */
export function numberParam(params: URLSearchParams, key: string): number | undefined {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
