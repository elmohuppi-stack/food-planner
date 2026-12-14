import { expect, test, type Page } from '@playwright/test';

/**
 * Abnahmefluss aus dem Plan (T20): Rezept anlegen → für den Haushalt (5 Personen) berechnen →
 * mit einem zweiten Rezept vergleichen.
 */
async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('E-Mail-Adresse').fill('e2e@example.test');
  await page.getByLabel('Passwort').fill(process.env.E2E_PASSWORD!);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: /Hallo/ })).toBeVisible();
}

async function createRecipe(page: Page, name: string, servings: string, lines: string[]) {
  await page.goto('/rezepte/neu');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel(/^Portionen/).fill(servings);
  await page.getByLabel(/Zutaten einfügen/).fill(lines.join('\n'));
  await page.getByRole('button', { name: 'Zutaten erkennen' }).click();
  await expect(page.getByText(`${lines.length} zugeordnet`, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '+ Schritt' }).click();
  await page.getByLabel('Schritt 1').fill('Alles vermengen.');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

test('Rezept anlegen, für 5 Personen berechnen und vergleichen', async ({ page }) => {
  await login(page);

  // Haushalt mit 5 Personen: 2 Erwachsene (1) und 3 Kinder (0,5) → 3,5 Portionen
  const members = [
    ['Anna', 1],
    ['Ben', 1],
    ['Cleo', 0.5],
    ['Dan', 0.5],
    ['Eli', 0.5],
  ] as const;
  for (const [name, portionFactor] of members) {
    const res = await page.request.post('/api/v1/household/members', {
      data: { name, portionFactor },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }

  await createRecipe(page, 'Quarkspeise', '4', [
    '250 g Magerquark',
    '2 EL Olivenöl',
    '1 Zwiebel, gewürfelt',
  ]);

  // Für den Haushalt berechnen
  await page.getByRole('button', { name: /Für den Haushalt \(3,5\)/ }).click();
  await expect(page.locator('#target')).toHaveValue('3,5');
  const facts = page.getByRole('region', { name: /Kennzahlen für/ });
  await expect(facts).toContainText('Gesamtkosten');
  await expect(facts).toContainText('€');
  await expect(facts).not.toContainText('≥'); // alle Preise und Nährwerte vorhanden
  // 250 g Quark × 3,5/4 = 218,75 g, angezeigt gerundet auf 218,8 g
  await expect(page.getByText(/218,8 g/).first()).toBeVisible();

  // Zweites Rezept und Vergleich
  await createRecipe(page, 'Nudeln mit Tomate', '2', ['200 g Spaghetti', '300 g Tomate']);
  await page.goto('/rezepte');
  await page.getByLabel('Quarkspeise zum Vergleich auswählen').check();
  await page.getByLabel('Nudeln mit Tomate zum Vergleich auswählen').check();
  await page.getByRole('link', { name: 'Vergleichen' }).click();
  await expect(page.getByRole('heading', { name: 'Rezepte vergleichen' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Quarkspeise' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nudeln mit Tomate' })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Kosten pro Portion/ })).toContainText('€');
});
