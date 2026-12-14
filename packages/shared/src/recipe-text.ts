/**
 * Zerlegt einen eingefügten Rezepttext regelbasiert in Titel, Portionen, Zutaten und Schritte.
 * Deterministisch und ohne KI; das Ergebnis wird immer in einer Prüfansicht bestätigt.
 */
export interface SplitRecipe {
  title: string;
  servings: number | null;
  ingredients: string[];
  steps: string[];
}

const INGREDIENT_HEADER =
  /^(?:#+\s*)?(?:zutaten(?:liste)?|du brauchst|ihr braucht|einkaufsliste)\s*(?:für[^:]*)?:?\s*$/i;
const STEP_HEADER =
  /^(?:#+\s*)?(?:zubereitung(?:sschritte)?|anleitung|schritte|so geht'?s|so wird'?s gemacht|zubereitungsweise|arbeitsschritte)\s*:?\s*$/i;
const SERVINGS = [
  /(?:für|ergibt|reicht für|portionen|personen)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:portionen?|personen?|stück|stk\.?)?/i,
  /(\d+(?:[.,]\d+)?)\s*(?:portionen?|personen?)\b/i,
];
const NUMBERED = /^\s*(?:schritt\s*)?\d+\s*[.):]\s+/i;
const STARTS_LIKE_INGREDIENT =
  /^\s*(?:[-•*–]\s*)?(?:\d|[½¼¾⅓⅔⅛]|etwas\b|eine?n?\b|ein paar\b|nach geschmack\b|prise\b)/i;

function clean(line: string): string {
  return line
    .replace(/^\s*[-•*–]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function findServings(lines: string[]): number | null {
  for (const l of lines) {
    if (l.length > 80) continue;
    for (const re of SERVINGS) {
      const m = re.exec(l);
      if (m) {
        const n = Number(m[1]!.replace(',', '.'));
        if (n > 0 && n <= 99) return n;
      }
    }
  }
  return null;
}

export function splitRecipeText(text: string): SplitRecipe {
  const raw = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim());
  const lines = raw.filter((l) => l !== '');
  const result: SplitRecipe = { title: '', servings: null, ingredients: [], steps: [] };
  if (lines.length === 0) return result;

  let mode: 'head' | 'ingredients' | 'steps' = 'head';
  const head: string[] = [];
  const stepRaw: string[] = [];
  let sawHeader = false;

  for (const line of lines) {
    if (INGREDIENT_HEADER.test(line)) {
      mode = 'ingredients';
      sawHeader = true;
      continue;
    }
    if (STEP_HEADER.test(line)) {
      mode = 'steps';
      sawHeader = true;
      continue;
    }
    if (mode === 'head') head.push(line);
    else if (mode === 'ingredients') result.ingredients.push(clean(line));
    else stepRaw.push(line);
  }

  if (!sawHeader) {
    // Ohne Überschriften: Titel, dann Zutatenzeilen (beginnen mit Menge), dann Fließtext als Schritte.
    const body = head.slice(1);
    let i = 0;
    while (
      i < body.length &&
      (STARTS_LIKE_INGREDIENT.test(body[i]!) || body[i]!.length <= 40) &&
      !NUMBERED.test(body[i]!)
    ) {
      if (
        !STARTS_LIKE_INGREDIENT.test(body[i]!) &&
        result.ingredients.length === 0 &&
        findServings([body[i]!]) === null
      )
        break;
      if (findServings([body[i]!]) !== null && !STARTS_LIKE_INGREDIENT.test(body[i]!)) {
        i++;
        continue;
      }
      if (
        !STARTS_LIKE_INGREDIENT.test(body[i]!) &&
        !/^[A-ZÄÖÜa-zäöüß][\wäöüß ,-]{0,30}$/.test(body[i]!)
      )
        break;
      result.ingredients.push(clean(body[i]!));
      i++;
    }
    stepRaw.push(...body.slice(i));
    head.length = Math.min(head.length, 1);
    result.servings = findServings(lines.slice(0, 4));
  } else {
    result.servings = findServings(head);
    if (result.servings === null) result.servings = findServings(lines.slice(0, 6));
  }

  const title = (head[0] ?? '')
    .replace(/^#+\s*/, '')
    .replace(/^rezept\s*:\s*/i, '')
    .trim();
  result.title = title.length <= 120 ? title : title.slice(0, 120);

  // Schritte: nummerierte Zeilen beginnen einen Schritt, Folgezeilen gehören dazu; sonst je Zeile ein Schritt.
  const numbered = stepRaw.some((l) => NUMBERED.test(l));
  for (const l of stepRaw) {
    if (numbered) {
      if (NUMBERED.test(l)) result.steps.push(l.replace(NUMBERED, '').trim());
      else if (result.steps.length > 0) result.steps[result.steps.length - 1] += ` ${l}`;
      else result.steps.push(l);
    } else {
      result.steps.push(l.replace(/^\s*[-•*–]\s+/, ''));
    }
  }
  result.ingredients = result.ingredients.filter((l) => l !== '');
  return result;
}
