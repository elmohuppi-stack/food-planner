/**
 * Schnittstelle für den späteren KI-gestützten Import (Foto, URL, unstrukturierter Text).
 * Phase 1 liefert nur das Interface; es gibt bewusst keine Implementierung und keinen
 * Netzwerkzugriff. Das Ergebnis wäre wie beim regelbasierten Import ein Entwurf, der in der
 * Prüfansicht bestätigt wird.
 */
export interface RecipeDraft {
  title: string;
  servings: number | null;
  ingredients: string[];
  steps: string[];
}

export interface LlmProvider {
  readonly name: string;
  recipeFromText(text: string, signal?: AbortSignal): Promise<RecipeDraft>;
  recipeFromImage?(image: Uint8Array, mimeType: string, signal?: AbortSignal): Promise<RecipeDraft>;
  recipeFromUrl?(url: string, signal?: AbortSignal): Promise<RecipeDraft>;
}
