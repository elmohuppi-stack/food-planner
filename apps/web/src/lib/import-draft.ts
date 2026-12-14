import type { SplitRecipe } from '@myfood/shared';

const KEY = 'myfood.import-draft';

/** Übergabe von der Importseite an den Editor; verschwindet nach dem Lesen. */
export function stashDraft(draft: SplitRecipe): void {
  sessionStorage.setItem(KEY, JSON.stringify(draft));
}

export function takeDraft(): SplitRecipe | null {
  if (typeof sessionStorage === 'undefined') return null;
  const raw = sessionStorage.getItem(KEY);
  if (!raw) return null;
  sessionStorage.removeItem(KEY);
  try {
    const d = JSON.parse(raw) as SplitRecipe;
    return Array.isArray(d.ingredients) && Array.isArray(d.steps) ? d : null;
  } catch {
    return null;
  }
}
