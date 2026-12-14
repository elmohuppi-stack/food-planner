/**
 * Beispieldaten für die Entwicklung: Startliste, Referenzpreise, Haushaltsmitglieder und zehn
 * Rezepte. Läuft nur mit NODE_ENV=development (SDD 4.1) und ist idempotent.
 *
 *   pnpm seed:dev [--email dev@example.test]
 *
 * Gibt es den Benutzer noch nicht, wird er mit einem zufälligen Passwort angelegt, das einmal in
 * der Konsole erscheint. Für einen vorhandenen Benutzer wird nichts am Passwort geändert.
 */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { createDb } from '../db/client.js';
import { migrateAndSeed } from '../db/migrate.js';
import { foods, users } from '../db/schema/index.js';
import { SESSION_COOKIE } from '../modules/auth/routes.js';
import { createSession } from '../modules/auth/sessions.js';
import { createUser } from '../modules/auth/users.js';
import { importStarterFoods } from '../modules/food-data/import.js';
import type { RecipeBody } from '@myfood/shared';

/** Cent pro kg bzw. l (grobe Supermarktpreise, nur Beispieldaten) */
const PRICES: Record<string, number> = {
  Zwiebel: 150,
  Knoblauch: 900,
  Karotte: 130,
  Kartoffel: 130,
  Tomate: 320,
  Paprika: 450,
  Gurke: 200,
  Zucchini: 280,
  Brokkoli: 380,
  Spinat: 600,
  Champignons: 650,
  Lauch: 280,
  Apfel: 280,
  Banane: 190,
  Zitrone: 300,
  Weizenmehl: 90,
  Haferflocken: 190,
  Spaghetti: 180,
  Reis: 280,
  Couscous: 350,
  Vollmilch: 115,
  Butter: 1100,
  Magerquark: 220,
  Naturjoghurt: 160,
  Sahne: 560,
  Gouda: 880,
  Parmesan: 2400,
  Mozzarella: 800,
  Ei: 400,
  Hähnchenbrust: 1100,
  Rinderhackfleisch: 1000,
  Lachs: 2200,
  'Rote Linsen': 350,
  Kichererbsen: 400,
  Tofu: 800,
  Olivenöl: 1000,
  Rapsöl: 330,
  Salz: 60,
  Zucker: 120,
  'Passierte Tomaten': 200,
  Tomatenmark: 700,
  Gemüsebrühe: 300,
  Sojasauce: 500,
  Honig: 900,
  Mandeln: 1500,
  Petersilie: 3500,
  Basilikum: 5000,
};

type Ing = [
  name: string,
  amount: number | null,
  unit: 'g' | 'ml' | 'el' | 'tl' | 'stueck' | 'bund' | 'prise' | 'zehe' | null,
  raw: string,
];
interface Seed {
  name: string;
  servings: number;
  minutes: number;
  category: string;
  tags: string[];
  ingredients: Ing[];
  steps: string[];
}

const RECIPES: Seed[] = [
  {
    name: 'Spaghetti Bolognese',
    servings: 4,
    minutes: 45,
    category: 'Mittagessen',
    tags: ['Klassiker', 'Familie'],
    ingredients: [
      ['Spaghetti', 400, 'g', '400 g Spaghetti'],
      ['Rinderhackfleisch', 400, 'g', '400 g Rinderhackfleisch'],
      ['Zwiebel', 1, 'stueck', '1 Zwiebel'],
      ['Karotte', 2, 'stueck', '2 Karotten'],
      ['Passierte Tomaten', 500, 'g', '500 g passierte Tomaten'],
      ['Tomatenmark', 2, 'el', '2 EL Tomatenmark'],
      ['Olivenöl', 2, 'el', '2 EL Olivenöl'],
      ['Salz', null, null, 'Salz'],
    ],
    steps: [
      'Zwiebel und Karotten fein würfeln und in Öl anschwitzen.',
      'Hackfleisch anbraten, Tomatenmark kurz mitrösten.',
      'Passierte Tomaten zugeben und 25 Minuten köcheln lassen.',
      'Spaghetti kochen und mit der Soße servieren.',
    ],
  },
  {
    name: 'Linsensuppe',
    servings: 4,
    minutes: 30,
    category: 'Suppen und Eintöpfe',
    tags: ['vegan', 'günstig'],
    ingredients: [
      ['Rote Linsen', 250, 'g', '250 g rote Linsen'],
      ['Zwiebel', 1, 'stueck', '1 Zwiebel'],
      ['Karotte', 2, 'stueck', '2 Karotten'],
      ['Gemüsebrühe', 1000, 'ml', '1 l Gemüsebrühe'],
      ['Olivenöl', 1, 'el', '1 EL Olivenöl'],
      ['Zitrone', 0.5, 'stueck', '1/2 Zitrone'],
    ],
    steps: [
      'Gemüse würfeln und in Öl andünsten.',
      'Linsen und Brühe zugeben, 15 Minuten kochen.',
      'Pürieren und mit Zitrone abschmecken.',
    ],
  },
  {
    name: 'Quarkspeise mit Apfel',
    servings: 2,
    minutes: 10,
    category: 'Desserts',
    tags: ['schnell'],
    ingredients: [
      ['Magerquark', 500, 'g', '500 g Magerquark'],
      ['Apfel', 2, 'stueck', '2 Äpfel'],
      ['Honig', 2, 'el', '2 EL Honig'],
    ],
    steps: ['Äpfel raspeln, mit Quark und Honig verrühren.'],
  },
  {
    name: 'Hähnchen-Gemüse-Pfanne',
    servings: 4,
    minutes: 30,
    category: 'Fleischgerichte',
    tags: ['Pfanne'],
    ingredients: [
      ['Hähnchenbrust', 500, 'g', '500 g Hähnchenbrust'],
      ['Paprika', 2, 'stueck', '2 Paprika'],
      ['Zucchini', 1, 'stueck', '1 Zucchini'],
      ['Reis', 250, 'g', '250 g Reis'],
      ['Sojasauce', 3, 'el', '3 EL Sojasauce'],
      ['Rapsöl', 2, 'el', '2 EL Rapsöl'],
    ],
    steps: [
      'Reis kochen.',
      'Fleisch und Gemüse in Streifen schneiden und in Öl braten.',
      'Mit Sojasauce ablöschen und mit dem Reis servieren.',
    ],
  },
  {
    name: 'Pfannkuchen',
    servings: 4,
    minutes: 25,
    category: 'Frühstück',
    tags: ['Familie', 'süß'],
    ingredients: [
      ['Weizenmehl', 250, 'g', '250 g Mehl'],
      ['Vollmilch', 500, 'ml', '500 ml Milch'],
      ['Ei', 3, 'stueck', '3 Eier'],
      ['Zucker', 1, 'el', '1 EL Zucker'],
      ['Butter', 30, 'g', '30 g Butter'],
      ['Salz', 1, 'prise', '1 Prise Salz'],
    ],
    steps: [
      'Alle Zutaten zu einem glatten Teig verrühren und 10 Minuten ruhen lassen.',
      'Portionsweise in Butter goldbraun ausbacken.',
    ],
  },
  {
    name: 'Kichererbsen-Curry',
    servings: 4,
    minutes: 35,
    category: 'Vegetarische Gerichte',
    tags: ['vegan', 'günstig'],
    ingredients: [
      ['Kichererbsen', 200, 'g', '200 g Kichererbsen (trocken)'],
      ['Passierte Tomaten', 400, 'g', '400 g passierte Tomaten'],
      ['Zwiebel', 1, 'stueck', '1 Zwiebel'],
      ['Knoblauch', 2, 'zehe', '2 Knoblauchzehen'],
      ['Reis', 250, 'g', '250 g Reis'],
      ['Olivenöl', 2, 'el', '2 EL Olivenöl'],
    ],
    steps: [
      'Kichererbsen vorkochen.',
      'Zwiebel und Knoblauch anbraten, Tomaten und Kichererbsen zugeben.',
      '15 Minuten köcheln und mit Reis servieren.',
    ],
  },
  {
    name: 'Ofenkartoffeln mit Quark',
    servings: 4,
    minutes: 50,
    category: 'Abendessen',
    tags: ['vegetarisch'],
    ingredients: [
      ['Kartoffel', 1000, 'g', '1 kg Kartoffeln'],
      ['Magerquark', 250, 'g', '250 g Magerquark'],
      ['Olivenöl', 2, 'el', '2 EL Olivenöl'],
      ['Petersilie', 0.5, 'bund', '1/2 Bund Petersilie'],
      ['Salz', null, null, 'Salz'],
    ],
    steps: [
      'Kartoffeln mit Öl und Salz bei 200 °C 40 Minuten backen.',
      'Quark mit Petersilie verrühren und dazu servieren.',
    ],
  },
  {
    name: 'Lachs mit Brokkoli',
    servings: 2,
    minutes: 25,
    category: 'Fischgerichte',
    tags: ['schnell'],
    ingredients: [
      ['Lachs', 300, 'g', '300 g Lachsfilet'],
      ['Brokkoli', 400, 'g', '400 g Brokkoli'],
      ['Zitrone', 1, 'stueck', '1 Zitrone'],
      ['Olivenöl', 1, 'el', '1 EL Olivenöl'],
    ],
    steps: ['Brokkoli 5 Minuten dämpfen.', 'Lachs in Öl braten, mit Zitronensaft beträufeln.'],
  },
  {
    name: 'Tomatensalat',
    servings: 2,
    minutes: 10,
    category: 'Salate',
    tags: ['Sommer', 'vegan'],
    ingredients: [
      ['Tomate', 400, 'g', '400 g Tomaten'],
      ['Zwiebel', 0.5, 'stueck', '1/2 Zwiebel'],
      ['Basilikum', 0.5, 'bund', '1/2 Bund Basilikum'],
      ['Olivenöl', 2, 'el', '2 EL Olivenöl'],
      ['Salz', null, null, 'Salz'],
    ],
    steps: [
      'Tomaten in Scheiben schneiden, Zwiebel in feine Ringe.',
      'Mit Öl, Salz und Basilikum mischen.',
    ],
  },
  {
    name: 'Haferbrei mit Banane',
    servings: 2,
    minutes: 10,
    category: 'Frühstück',
    tags: ['schnell', 'günstig'],
    ingredients: [
      ['Haferflocken', 80, 'g', '80 g Haferflocken'],
      ['Vollmilch', 400, 'ml', '400 ml Milch'],
      ['Banane', 1, 'stueck', '1 Banane'],
      ['Mandeln', 20, 'g', '20 g Mandeln'],
    ],
    steps: [
      'Haferflocken in der Milch aufkochen und 3 Minuten quellen lassen.',
      'Mit Bananenscheiben und Mandeln servieren.',
    ],
  },
];

async function main() {
  const { values } = parseArgs({
    options: { email: { type: 'string', default: 'dev@example.test' } },
  });
  const config = loadConfig({ ...process.env, LOG_LEVEL: 'silent' });
  if (config.NODE_ENV !== 'development') {
    console.error(
      `Abbruch: seed-dev läuft nur mit NODE_ENV=development (aktuell: ${config.NODE_ENV}).`,
    );
    process.exit(1);
  }
  await migrateAndSeed(config.DATABASE_URL);
  const { db, sql } = createDb(config.DATABASE_URL, { max: 2 });
  const app = await buildApp({ config, db });
  try {
    const starter = await importStarterFoods(db);
    console.log(`Startliste: ${starter.created} neu, ${starter.skipped} vorhanden.`);

    for (const [name, cents] of Object.entries(PRICES)) {
      await db
        .update(foods)
        .set({ referencePriceCentsPerK: String(cents) })
        .where(eq(foods.name, name));
    }

    const email = values.email.toLowerCase();
    let [user] = await db.select().from(users).where(eq(users.email, email));
    if (!user) {
      const password = randomBytes(12).toString('hex');
      await createUser(db, { email, password, displayName: 'Dev', householdName: 'Dev-Haushalt' });
      [user] = await db.select().from(users).where(eq(users.email, email));
      console.log(`Benutzer ${email} angelegt, Passwort (nur jetzt sichtbar): ${password}`);
    }
    const session = await createSession(db, user!.id, config.SESSION_SECRET, 1);
    const cookies = { [SESSION_COOKIE]: session.token };
    const call = async (method: 'GET' | 'POST', url: string, payload?: unknown) => {
      const res = await app.inject({
        method,
        url: `/api/v1${url}`,
        cookies,
        ...(payload ? { payload: payload as object } : {}),
      });
      if (res.statusCode >= 400) throw new Error(`${method} ${url}: ${res.statusCode} ${res.body}`);
      return res.json();
    };

    const members = (await call('GET', '/household/members')).members as unknown[];
    if (members.length === 0) {
      for (const [name, portionFactor] of [
        ['Anna', 1],
        ['Ben', 1],
        ['Clara', 0.8],
        ['David', 0.5],
        ['Emma', 0.5],
      ] as const) {
        await call('POST', '/household/members', { name, portionFactor });
      }
      console.log('5 Haushaltsmitglieder angelegt.');
    }

    const reference = await call('GET', '/reference');
    const catId = new Map<string, string>(
      reference.recipeCategories.map((c: { id: string; name: string }) => [c.name, c.id]),
    );
    const foodId = new Map<string, string>();
    const have = new Set<string>(
      ((await call('GET', '/recipes?pageSize=100')).items as { name: string }[]).map((r) => r.name),
    );

    let created = 0;
    for (const r of RECIPES) {
      if (have.has(r.name)) continue;
      const ingredients: NonNullable<RecipeBody['ingredients']> = [];
      for (const [name, amount, unit, rawText] of r.ingredients) {
        if (!foodId.has(name)) {
          const found = (await call('GET', `/foods?q=${encodeURIComponent(name)}&pageSize=20`))
            .items as { id: string; name: string }[];
          const exact = found.find((f) => f.name === name);
          if (!exact) throw new Error(`Lebensmittel „${name}“ nicht gefunden.`);
          foodId.set(name, exact.id);
        }
        ingredients.push({ rawText, foodId: foodId.get(name)!, amount, unit });
      }
      await call('POST', '/recipes', {
        name: r.name,
        servings: r.servings,
        totalMinutes: r.minutes,
        categoryIds: catId.has(r.category) ? [catId.get(r.category)] : [],
        tags: r.tags,
        ingredients,
        steps: r.steps,
      });
      created++;
    }
    console.log(`Rezepte: ${created} neu, ${RECIPES.length - created} vorhanden.`);
  } finally {
    await app.close();
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
