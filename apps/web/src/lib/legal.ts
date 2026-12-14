/**
 * Angaben für die Datenschutzseite. Die Anschrift steht nirgends in der App und nicht im
 * Repository: Das Impressum und der gemeinsame Teil der Datenschutzerklärung liegen zentral
 * unter elmarhepp.de. Name und E-Mail kommen beim Build aus der Server-.env.
 *
 * Wichtig für Vite: Die Variablen müssen ausgeschrieben gelesen werden, ein dynamischer
 * Schlüssel wird nicht ersetzt.
 */
const PLACEHOLDER_NAME = '[bitte VITE_LEGAL_NAME setzen]';
const PLACEHOLDER_EMAIL = '[bitte VITE_LEGAL_EMAIL setzen]';

export const LEGAL = {
  name: (import.meta.env.VITE_LEGAL_NAME as string | undefined)?.trim() || PLACEHOLDER_NAME,
  email: (import.meta.env.VITE_LEGAL_EMAIL as string | undefined)?.trim() || PLACEHOLDER_EMAIL,
  impressumUrl: 'https://elmarhepp.de/impressum',
  centralPrivacyUrl: 'https://elmarhepp.de/datenschutz',
} as const;
