/** Nur Adressen innerhalb der App: verhindert Weiterleitung auf fremde Seiten nach der Anmeldung. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return '/';
  return value;
}
