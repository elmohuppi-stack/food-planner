import type { ExternalProduct } from '@myfood/shared';

/** Quelle für Produkt- und Nährwertdaten. Austauschbar, in Tests durch eine Attrappe ersetzt. */
export interface FoodDataProvider {
  /** null, wenn der Anbieter die EAN nicht kennt. Wirft ProviderError bei Störungen. */
  getProductByBarcode(ean: string): Promise<ExternalProduct | null>;
  searchProducts(query: string): Promise<ExternalProduct[]>;
}

/** Anbieter nicht erreichbar, zu langsam oder mit unbrauchbarer Antwort. */
export class ProviderError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ProviderError';
  }
}
