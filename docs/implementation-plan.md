# MyFood – Technischer Implementierungsplan (Phase 1)

**Stand:** 13.12.2026
**Grundlage:** MyFood Software Design Document v1.0
**Umfang:** Phase 1 (MVP: Kochbuch und Analyse) im Detail; Phasen 2–4 nur so weit, wie sie Entscheidungen in Phase 1 beeinflussen.

---

## 1. Ziel von Phase 1

Abnahmekriterium aus dem SDD:

> Ein Rezept kann angelegt werden. Die Anwendung berechnet für fünf Personen automatisch die benötigten Zutaten, Gesamtkosten und Nährwerte pro Portion. Die Ergebnisse lassen sich mit anderen Rezepten vergleichen.

Konkret liefert Phase 1 vier Bildschirmbereiche plus die Erfassung dahinter:

1. **Dashboard** (in Phase 1 reduziert: Rezept-Kennzahlen, unvollständige Daten, zuletzt gekocht)
2. **Rezeptübersicht** mit kombinierbaren Filtern und Sortierung
3. **Rezeptdetails** mit Portionsrechner, Kosten- und Nährwertanalyse
4. **Lebensmittelverwaltung** (Lebensmittel, Produkte, Preise, Umrechnungen)

Dazu kommen **Rezepteditor mit Zutaten-Parser** und **Haushaltseinstellungen** (Mitglieder mit Portionsfaktoren), weil sonst das Abnahmekriterium nicht erreichbar ist.

---

## 2. Technologie-Entscheidungen

| Bereich         | Entscheidung                                                                                    | Begründung                                           |
| --------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Sprache         | TypeScript überall, `strict`                                                                    | Gemeinsame Typen Frontend/Backend                    |
| Monorepo        | pnpm Workspaces                                                                                 | Einfach, schnell, keine Extra-Tools                  |
| Frontend        | SvelteKit (adapter-static, SPA-Modus) + Vite                                                    | Reaktive Neuberechnung, wenig Boilerplate, PWA-fähig |
| Styling         | Eigenes CSS mit Custom Properties (Design-Tokens)                                               | Ruhiges Design ohne UI-Framework-Ballast             |
| Diagramme       | Chart.js                                                                                        | Wie im SDD vorgesehen                                |
| Backend         | Node.js 22 LTS + Fastify 5                                                                      | Schnell, Schema-basiert, gute TS-Unterstützung       |
| Validierung     | Zod (geteilte Schemas in `packages/shared`)                                                     | Eine Quelle für API-Verträge                         |
| Datenbank       | PostgreSQL 17 + Erweiterung `pg_trgm`                                                           | Unscharfe Suche für Zutatenzuordnung                 |
| DB-Zugriff      | Drizzle ORM + drizzle-kit Migrationen                                                           | Typsicher, SQL-nah, Migrationen versioniert          |
| Dezimalrechnung | `decimal.js`                                                                                    | Keine Float-Fehler bei Geld und Mengen               |
| Tests           | Vitest (Unit + Integration), Playwright (E2E, wenige Kernflüsse)                                |                                                      |
| Bilder          | Upload auf Volume, Verkleinerung mit `sharp`                                                    | Keine Cloud-Abhängigkeit                             |
| Auth            | Session-Cookie (httpOnly, secure), Passwort-Hash mit argon2                                     | Privat, aber geschützt                               |
| Betrieb         | Docker Compose: `web` (Nginx + statisches Frontend), `api`, `db`; Backups via `pg_dump`-Cronjob |                                                      |

**Bewusst nicht in Phase 1:** Hintergrundjob-Queue (stattdessen synchrone Neuberechnung), Redis, LLM-Provider (nur Interface vorbereitet), Mehrbenutzer-Rechte.

---

## 3. Projektstruktur

```
food-planner/
├── apps/
│   ├── api/                    # Fastify-Backend
│   │   ├── src/
│   │   │   ├── server.ts
│   │   │   ├── config.ts       # Env-Variablen, mit Zod validiert
│   │   │   ├── db/
│   │   │   │   ├── schema/     # Drizzle-Schema, eine Datei pro Bereich
│   │   │   │   ├── migrations/ # generiert von drizzle-kit, eingecheckt
│   │   │   │   └── client.ts
│   │   │   ├── modules/        # Ein Ordner pro Fachmodul
│   │   │   │   ├── auth/
│   │   │   │   ├── household/
│   │   │   │   ├── foods/
│   │   │   │   ├── products/
│   │   │   │   ├── prices/
│   │   │   │   ├── recipes/
│   │   │   │   ├── ingredient-parser/
│   │   │   │   ├── metrics/    # Lädt Daten, ruft packages/calc, speichert Snapshots
│   │   │   │   └── uploads/
│   │   │   └── providers/      # Adapter für externe Daten (Kap. 16 SDD)
│   │   │       ├── food-data/  # FoodDataProvider: OpenFoodFacts
│   │   │       └── llm/        # LlmProvider-Interface (Phase 1: nur Stub)
│   │   └── test/
│   └── web/                    # SvelteKit-Frontend
│       └── src/
│           ├── lib/
│           │   ├── api/        # Typisierter API-Client
│           │   ├── components/
│           │   └── styles/
│           └── routes/
│               ├── +layout.svelte
│               ├── +page.svelte              # Dashboard
│               ├── rezepte/
│               │   ├── +page.svelte          # Übersicht
│               │   ├── neu/+page.svelte
│               │   └── [id]/
│               │       ├── +page.svelte      # Details
│               │       └── bearbeiten/+page.svelte
│               ├── lebensmittel/
│               │   ├── +page.svelte
│               │   └── [id]/+page.svelte
│               ├── einstellungen/+page.svelte
│               └── login/+page.svelte
├── packages/
│   ├── calc/                   # Reine Berechnungslogik, keine I/O
│   │   ├── src/
│   │   │   ├── units.ts
│   │   │   ├── nutrition.ts
│   │   │   ├── cost.ts
│   │   │   ├── scaling.ts
│   │   │   └── index.ts
│   │   └── test/
│   └── shared/                 # Zod-Schemas, DTO-Typen, Enums, Konstanten
├── scripts/
│   ├── import-bls.ts           # BLS-4.0-Import
│   └── seed-dev.ts             # Beispieldaten, nur Entwicklungsmodus
├── docker/
│   ├── nginx.conf
│   └── backup.sh
├── docs/
├── docker-compose.yml
├── docker-compose.dev.yml
├── .env.example
└── package.json
```

**Regel:** `packages/calc` importiert nichts aus `apps/*` und hat keinen DB-Zugriff. Das Backend lädt die Eingabedaten, ruft die reinen Funktionen auf und speichert das Ergebnis. Dadurch ist die Rechenlogik vollständig testbar und reproduzierbar (Kap. 17 SDD). Das Frontend nutzt dasselbe Paket für die sofortige Vorschau im Portionsrechner. Maßgeblich bleibt das Backend-Ergebnis.

---

## 4. Einheiten-Modell

Das ist der fehleranfälligste Teil und wird zuerst gebaut.

### 4.1 Basiseinheiten

Jede Menge wird intern in eine von drei Basisdimensionen überführt:

| Dimension | Basiseinheit |
| --------- | ------------ |
| `mass`    | g            |
| `volume`  | ml           |
| `count`   | Stück        |

### 4.2 Einheitenkatalog (fest im Code, `packages/shared/units.ts`)

| Code                                                                       | Anzeige | Dimension | Faktor zur Basis | Art                                             |
| -------------------------------------------------------------------------- | ------- | --------- | ---------------- | ----------------------------------------------- |
| `mg`                                                                       | mg      | mass      | 0,001            | fest                                            |
| `g`                                                                        | g       | mass      | 1                | fest                                            |
| `kg`                                                                       | kg      | mass      | 1000             | fest                                            |
| `ml`                                                                       | ml      | volume    | 1                | fest                                            |
| `cl`                                                                       | cl      | volume    | 10               | fest                                            |
| `l`                                                                        | l       | volume    | 1000             | fest                                            |
| `tl`                                                                       | TL      | volume    | 5                | Haushaltsmaß                                    |
| `el`                                                                       | EL      | volume    | 15               | Haushaltsmaß                                    |
| `tasse`                                                                    | Tasse   | volume    | 150              | Haushaltsmaß                                    |
| `prise`                                                                    | Prise   | mass      | 0,5              | Haushaltsmaß                                    |
| `stueck`                                                                   | Stück   | count     | 1                | fest                                            |
| `bund`, `dose`, `packung`, `scheibe`, `zehe`, `becher`, `glas`, `handvoll` | …       | —         | —                | **nur über lebensmittelspezifische Umrechnung** |

Aliase (für den Parser): `Gramm`, `gr.`, `Esslöffel`, `EL.`, `Teelöffel`, `Liter`, `Stk.`, `St.`, `Pck.`, `Pkg.`, `Knoblauchzehe` → `zehe` usw.

### 4.3 Lebensmittelspezifische Umrechnungen

Tabelle `food_unit_conversions`: für ein Lebensmittel, wie viel Gramm eine Einheit ergibt.

- `Zwiebel`: `stueck` → 80 g
- `Petersilie`: `bund` → 30 g
- `Kidneybohnen (Dose)`: `dose` → 240 g (Abtropfgewicht)
- `Olivenöl`: Dichte 0,91 g/ml (Feld `foods.density_g_per_ml`)

### 4.4 Auflösungsalgorithmus (`calc/units.ts`)

```
toGrams(amount, unit, food) → { grams } | { error: 'UNCONVERTIBLE', reason }

1. Gibt es eine Umrechnung food_unit_conversions(food, unit)? → amount × grams
2. unit.dimension = mass   → amount × factor
3. unit.dimension = volume → ml = amount × factor; braucht food.density_g_per_ml
                              (fehlt die Dichte und ist das Lebensmittel auf ml normiert → Ergebnis in ml)
                              sonst UNCONVERTIBLE
4. unit.dimension = count  → braucht Umrechnung "stueck" für food, sonst UNCONVERTIBLE
5. sonst UNCONVERTIBLE
```

Nährwerte und Preise beziehen sich auf die **Referenzbasis** des Lebensmittels (`foods.base_unit` = `g` oder `ml`). Der Algorithmus liefert also „Menge in Referenzbasis“. Unumrechenbare Zutaten werden **nie** still ignoriert: sie erscheinen im Ergebnis als `issues[]`, und das Rezept wird als unvollständig markiert.

---

## 5. Datenbankschema (Phase 1)

Alle Tabellen haben `id` (uuid, `gen_random_uuid()`), `created_at`, `updated_at`. Fremdschlüssel mit `ON DELETE RESTRICT`, wenn nicht anders angegeben. Haushaltsbezogene Tabellen tragen `household_id`, damit später Mehrbenutzer möglich ist.

### 5.1 Haushalt und Benutzer

```sql
households (
  id, name text not null,
  default_cost_strategy text not null default 'last_purchase'
    -- 'last_purchase' | 'cheapest' | 'average' | 'reference'
)

users (
  id, household_id → households,
  email text unique not null, password_hash text not null,
  display_name text, role text not null default 'owner'   -- später: 'member', 'viewer'
)

household_members (
  id, household_id → households,
  name text not null,
  portion_factor numeric(4,2) not null default 1.00,   -- Erwachsener 1.0, Kind z. B. 0.6
  sort_order int not null default 0,
  active boolean not null default true
)

sessions (id, user_id → users, expires_at timestamptz)
```

**Portionslogik:** Ein Rezept ist für `servings` Standardportionen (Faktor 1,0) definiert. „Für den Haushalt kochen“ bedeutet: Zielportionen = Summe der `portion_factor` aktiver Mitglieder (z. B. 1,0 + 1,0 + 0,8 + 0,6 + 0,5 = 3,9). Die Nährwertanzeige zeigt Werte **pro Standardportion** und optional **pro Mitglied** (Standardportion × Faktor).

### 5.2 Lebensmittel

```sql
food_categories (id, name text unique, sort_order int)
  -- Gemüse, Obst, Getreide & Teigwaren, Milchprodukte, Fleisch, Fisch,
  -- Hülsenfrüchte, Öle & Fette, Gewürze, Backzutaten, Getränke, Sonstiges

foods (
  id, household_id → households null,        -- null = globaler Stammdatensatz (z. B. BLS)
  name text not null,
  category_id → food_categories,
  base_unit text not null check (base_unit in ('g','ml')),
  density_g_per_ml numeric(6,3) null,
  diet_flags text[] not null default '{}',    -- 'vegetarian','vegan','gluten_free','lactose_free'
  season_months int[] null,                   -- 1–12, Phase 1 nur gespeichert
  reference_price_cents numeric(12,4) null,   -- pro 1000 base_unit (also €-Cent/kg bzw. /l)
  bls_code text null unique,
  notes text
)
create index on foods using gin (name gin_trgm_ops);

food_aliases (id, food_id → foods on delete cascade, alias text not null)
create index on food_aliases using gin (alias gin_trgm_ops);
  -- "Hähnchenbrust" ↔ "Hühnerbrustfilet", "Quark mager" ↔ "Magerquark"

food_unit_conversions (
  id, food_id → foods on delete cascade,
  unit text not null,                 -- Code aus Einheitenkatalog
  grams numeric(10,3) not null,       -- bzw. ml, wenn base_unit = 'ml'
  source text not null default 'manual',
  unique (food_id, unit)
)

food_alternatives (food_id → foods, alternative_food_id → foods, note text,
  primary key (food_id, alternative_food_id))
```

### 5.3 Nährwerte mit Herkunft

```sql
nutrition_sources (
  id, code text unique,         -- 'bls_4_0', 'off', 'manual', 'label'
  name text, license text, url text,
  quality_rank int not null     -- niedrig = vertrauenswürdiger, für die Auswahl
)

nutrient_definitions (
  code text primary key,        -- 'energy_kcal','protein','carbs','fat',
                                -- 'sat_fat','fiber','sugar','salt'
  name text, unit text,         -- 'kcal' | 'g'
  required boolean              -- Pflichtwerte nach SDD 7.1
)

food_nutrients (
  id,
  food_id → foods null, product_id → food_products null,  -- genau eins gesetzt
  nutrient_code → nutrient_definitions,
  per_100 numeric(10,3) not null,    -- pro 100 g bzw. 100 ml
  source_id → nutrition_sources,
  retrieved_at timestamptz not null,
  check (num_nonnulls(food_id, product_id) = 1),
  unique nulls not distinct (food_id, product_id, nutrient_code, source_id)
)
```

Pro Lebensmittel und Nährstoff kann es mehrere Quellen geben. Verwendet wird die mit dem niedrigsten `quality_rank` (manuelle Korrektur > Verpackungsangabe > BLS > OFF). Ein **fehlender Eintrag ist „unbekannt“, nie 0**. Ein explizit erfasstes 0 ist eine echte Null.

### 5.4 Produkte, Händler, Preise

```sql
stores (id, household_id, name text, chain text null)   -- "REWE Musterstraße", chain 'rewe'

food_products (
  id, household_id null,
  food_id → foods not null,               -- jedes Produkt gehört zu genau einem Lebensmittel
  name text not null, brand text null,
  package_size numeric(10,3) not null,    -- in base_unit des Lebensmittels
  ean text null,
  source text not null default 'manual',  -- 'manual' | 'off'
  retrieved_at timestamptz null
)
create unique index on food_products (ean) where ean is not null;

product_prices (
  id, product_id → food_products, store_id → stores null,
  price_cents int not null,               -- Packungspreis in Cent
  package_size numeric(10,3) not null,    -- Größe zum Zeitpunkt des Preises (Shrinkflation!)
  unit_price_cents numeric(12,4) generated always as
    (price_cents * 1000 / package_size) stored,   -- Cent pro kg bzw. l
  observed_on date not null,
  kind text not null,                     -- 'purchase' | 'manual' | 'receipt' | 'open_prices' | …
  is_offer boolean not null default false
)
```

Preise sind **nur einfügbar, nie überschreibbar**. Damit ist die Historisierung automatisch gegeben. Die Tabelle deckt `price_history` aus dem SDD ab. Eine eigene Tabelle `price_sources` ist in Phase 1 nicht nötig (`kind` reicht).

### 5.5 Rezepte

```sql
recipe_categories (id, name text unique, sort_order int)    -- die 12 Kategorien aus SDD 5.1
tags (id, household_id, name text, unique (household_id, name))

recipes (
  id, household_id → households,
  name text not null, description text,
  image_path text null,
  servings numeric(5,2) not null,         -- Standardportionen
  prep_minutes int null, total_minutes int null,
  difficulty smallint null check (difficulty between 1 and 3),
  rating smallint null check (rating between 1 and 5),
  is_favorite boolean not null default false,
  notes text,
  parent_recipe_id → recipes null,        -- Varianten (Phase 4 nutzt das)
  variant_label text null,
  source_url text null,
  last_cooked_on date null,
  archived_at timestamptz null
)

recipe_category_links (recipe_id, category_id, primary key (recipe_id, category_id))
recipe_tag_links      (recipe_id, tag_id,      primary key (recipe_id, tag_id))

recipe_ingredients (
  id, recipe_id → recipes on delete cascade,
  position int not null,
  group_label text null,                  -- "Für die Soße"
  raw_text text not null,                 -- Originaleingabe, z. B. "2 EL Olivenöl"
  food_id → foods null,                   -- null = noch nicht zugeordnet
  amount numeric(10,3) null,              -- null bei "nach Geschmack"
  unit text null,
  preparation text null,                  -- "gewürfelt"
  optional boolean not null default false
)

recipe_steps (id, recipe_id → recipes on delete cascade, position int, text text not null)

recipe_cook_log (id, recipe_id, cooked_on date, servings numeric(5,2), note text)
```

Rezepte hängen an **Lebensmitteln, nicht an Produkten** (SDD 14). Welches Produkt und welcher Preis verwendet wird, entscheidet die Kostenstrategie zur Rechenzeit.

### 5.6 Kennzahlen-Snapshots

```sql
recipe_metrics (
  recipe_id → recipes on delete cascade,
  cost_strategy text not null,
  calc_version int not null,              -- bei Änderung der Rechenlogik erhöhen
  computed_at timestamptz not null,
  inputs_hash text not null,              -- Hash der Eingabedaten → reproduzierbar
  servings numeric(5,2) not null,
  total_cost_cents numeric(12,2) null,
  cost_per_serving_cents numeric(12,2) null,
  cost_complete boolean not null,
  kcal_per_serving numeric(10,2) null,
  protein_per_serving numeric(10,2) null,
  carbs_per_serving numeric(10,2) null,
  fat_per_serving numeric(10,2) null,
  fiber_per_serving numeric(10,2) null,
  sat_fat_per_serving numeric(10,2) null,
  sugar_per_serving numeric(10,2) null,
  salt_per_serving numeric(10,2) null,
  nutrition_complete boolean not null,
  protein_per_euro numeric(10,2) null,
  cost_per_100g_protein_cents numeric(12,2) null,
  diet_flags text[] not null,             -- Schnittmenge der Zutaten-Flags
  issues jsonb not null default '[]',     -- [{ingredientId, type, message}]
  detail jsonb not null,                  -- Aufschlüsselung je Zutat für die Detailansicht
  primary key (recipe_id, cost_strategy)
)
```

Die Snapshots ermöglichen schnelle Filter und Sortierung in der Übersicht (SDD 5.2). Sie werden **synchron neu berechnet**, sobald sich ein Rezept, ein verwendetes Lebensmittel, eine Umrechnung, ein Nährwert oder ein Preis ändert (Modul `metrics`, Funktion `recomputeForFood(foodId)` bzw. `recomputeRecipe(recipeId)`). Bei wenigen hundert Rezepten ist das in Millisekunden erledigt; eine Job-Queue braucht es erst später.

### 5.7 Später (nur zur Orientierung, nicht in Phase 1 anlegen)

- Phase 2: `meal_plans`, `planned_meals`, `pantry_items`, `pantry_movements`, `shopping_lists`, `shopping_list_items`
- Phase 3: `purchases`, `purchase_items`, `receipts` (Kassenzettel schreiben `product_prices` mit `kind='receipt'`)
- Phase 4: Varianten über `recipes.parent_recipe_id`, KI-Vorschläge als Entwurf

---

## 6. Berechnungslogik (`packages/calc`)

Alle Funktionen sind rein: Eingabe ist ein vollständig geladenes Objekt, Ausgabe ein Ergebnis mit `issues`. Gerechnet wird mit `Decimal`, gerundet nur bei der Anzeige.

### 6.1 Eingabetyp

```ts
type RecipeCalcInput = {
  servings: Decimal;
  targetServings: Decimal; // für Portionsrechner
  costStrategy: CostStrategy;
  ingredients: Array<{
    id: string;
    amount: Decimal | null;
    unit: UnitCode | null;
    optional: boolean;
    food: null | {
      id: string;
      baseUnit: 'g' | 'ml';
      densityGPerMl: Decimal | null;
      conversions: Record<UnitCode, Decimal>;
      nutrients: Partial<Record<NutrientCode, Decimal>>; // pro 100, beste Quelle
      dietFlags: DietFlag[];
      referencePriceCentsPerK: Decimal | null;
      prices: Array<{
        unitPriceCentsPerK: Decimal;
        observedOn: string;
        kind: PriceKind;
        isOffer: boolean;
      }>;
    };
  }>;
};
```

### 6.2 Ablauf

1. **Skalieren:** `scale = targetServings / servings`; jede Menge × `scale`.
2. **Umrechnen:** `toBase(amount, unit, food)` → Menge in g/ml oder Issue `UNCONVERTIBLE`.
3. **Nährwerte:** pro Nährstoff `Σ menge/100 × per_100`. Fehlt der Wert bei einer nicht optionalen Zutat → Issue `NUTRIENT_MISSING` und `nutrition_complete = false`. Die Summe wird trotzdem ausgewiesen, aber als **Mindestwert** gekennzeichnet („≥ 520 kcal“).
4. **Kosten:** Preis je Zutat nach Strategie:
   - `last_purchase`: jüngster Preis mit `kind in ('purchase','receipt')`, sonst Fallback auf `average`
   - `cheapest`: niedrigster `unit_price` der letzten 90 Tage (Angebote eingeschlossen, gekennzeichnet)
   - `average`: Mittelwert der letzten 90 Tage, ohne Angebote
   - `reference`: `foods.reference_price_cents`
   - Fallback-Kette jeweils bis `reference`; die tatsächlich verwendete Grundlage wird pro Zutat mit Datum zurückgegeben (`priceBasis: { strategyUsed, observedOn, isEstimate }`). Preise älter als 180 Tage gelten als `historical`.
   - Verbrauchskosten = `menge × unit_price / 1000`.
5. **Pro Portion:** Summen ÷ `targetServings`.
6. **Abgeleitete Kennzahlen:** Eiweiß pro Euro = `protein_g / (kosten_cent/100)`; Kosten pro 100 g Eiweiß = `kosten_cent / protein_g × 100`. Nur bei vollständigen Werten, sonst `null`.
7. **Ernährungsform:** `vegetarian` nur, wenn alle zugeordneten Zutaten das Flag tragen **und** keine Zutat unzugeordnet ist.

Optionale Zutaten werden nicht eingerechnet, aber separat ausgewiesen.

### 6.3 Ausgabetyp

```ts
type RecipeCalcResult = {
  perIngredient: Array<{ id; baseAmount; costCents; priceBasis; nutrients; issues }>;
  totals: { costCents; nutrients };
  perServing: { costCents; nutrients };
  perMember?: Array<{ memberId; factor; costCents; nutrients }>;
  derived: { proteinPerEuro; costPer100gProteinCents };
  completeness: { cost: boolean; nutrition: boolean };
  dietFlags: DietFlag[];
  issues: Issue[];
};
```

### 6.4 Pflicht-Tests (Auswahl)

- Beispieltabelle aus SDD Kap. 8 ergibt exakt 515,4 Cent → Anzeige 5,15 €. (Das SDD nennt 5,16 €, weil dort jede Zeile einzeln gerundet wurde; laut Regel „erst am Ende runden“ ist 5,15 € korrekt. Die Zeilen werden gerundet angezeigt, die Summe aber aus den ungerundeten Werten gebildet.)
- 0,1 + 0,2 Cent-Fehler treten nicht auf (Decimal).
- `2 EL Olivenöl` mit Dichte 0,91 → 27,3 g.
- `1 Bund Petersilie` ohne Umrechnung → Issue, Kosten unvollständig, keine stille 0.
- Fehlender Ballaststoffwert → `nutrition_complete=false`, Pflichtwerte trotzdem berechnet.
- Skalierung 4 → 5 Portionen verändert Pro-Portion-Werte nicht, Gesamtwerte × 1,25.
- Kostenstrategie-Fallback greift und wird ausgewiesen.
- Shrinkflation: gleiches Produkt, neue Packungsgröße → korrekter Grundpreis je Datensatz.

Zielabdeckung für `packages/calc`: ≥ 95 % Zeilen.

---

## 7. Zutaten-Parser (`modules/ingredient-parser`)

Zentrale Komfortfunktion für „Rezept in wenigen Minuten anlegen“.

### 7.1 Parsen (regelbasiert, deterministisch)

Eingabe: eine Zeile, z. B. `1 ½ EL Olivenöl, extra vergine` oder `2-3 Zwiebeln, gewürfelt`.

1. Normalisieren: Unicode-Brüche (`½ ¼ ¾ ⅓`), `1/2`, Dezimalkomma, Bereiche (`2-3` → Mittelwert 2,5, Originaltext bleibt erhalten).
2. Menge erkennen (führend).
3. Einheit über Alias-Tabelle erkennen.
4. Rest = Lebensmittelname; Zusätze nach Komma oder in Klammern → `preparation`.
5. Sonderfälle: „etwas“, „nach Geschmack“, „Salz und Pfeffer“ → `amount = null`, keine Kosten- und Nährwertrelevanz, aber kein Fehler.

### 7.2 Zuordnen

- Suche in `foods.name` und `food_aliases.alias` mit `pg_trgm`-Ähnlichkeit, Ergebnis: Top 5 Kandidaten mit Score.
- Score ≥ 0,6 und klarer Abstand zum Zweitplatzierten → automatisch vorausgewählt, sonst Auswahl durch den Nutzer.
- Wird eine Zuordnung manuell bestätigt und weicht der Text vom Namen ab, wird er als neuer Alias gespeichert (lernt mit).
- Kein Treffer → „Neues Lebensmittel anlegen“ direkt aus dem Editor (Kurzformular).

### 7.3 Text-Import (Phase 1, letzte Aufgabe)

Ganzer Rezepttext eingefügt → regelbasierte Trennung in Titel, Zutatenblock, Schritte → Parser je Zeile → **Prüfansicht** vor dem Speichern. Der KI-gestützte Import (Foto, URL) kommt über das `LlmProvider`-Interface in einer späteren Phase; Phase 1 legt nur das Interface an.

---

## 8. REST-API

Präfix `/api/v1`. JSON, Zod-validiert, Fehlerformat `{ error: { code, message, details? } }`. Alle Endpunkte außer Login erfordern eine Session. Beträge in Cent als Strings mit Dezimalstellen, wenn nicht ganzzahlig.

### Auth & Haushalt

| Methode        | Pfad                     | Zweck                          |
| -------------- | ------------------------ | ------------------------------ |
| POST           | `/auth/login`            | Login, setzt Cookie            |
| POST           | `/auth/logout`           |                                |
| GET            | `/auth/me`               | aktueller Benutzer + Haushalt  |
| GET / PATCH    | `/household`             | Name, Standard-Kostenstrategie |
| GET / POST     | `/household/members`     |                                |
| PATCH / DELETE | `/household/members/:id` |                                |

### Lebensmittel

| Methode              | Pfad                                    | Zweck                                                                   |
| -------------------- | --------------------------------------- | ----------------------------------------------------------------------- |
| GET                  | `/foods?q=&category=&incomplete=&page=` | Liste/Suche; `incomplete=true` → fehlende Nährwerte/Preise/Umrechnungen |
| GET                  | `/foods/search?q=`                      | Schnellsuche für Autocomplete (Trigram, Top 10)                         |
| POST                 | `/foods`                                | anlegen                                                                 |
| GET / PATCH / DELETE | `/foods/:id`                            | Löschen nur ohne Rezeptverwendung                                       |
| PUT                  | `/foods/:id/nutrients`                  | manuelle Nährwerte (Quelle `manual`)                                    |
| GET / PUT            | `/foods/:id/conversions`                | Einheitenumrechnungen                                                   |
| POST / DELETE        | `/foods/:id/aliases`                    |                                                                         |
| GET                  | `/foods/:id/usage`                      | Rezepte, die das Lebensmittel nutzen                                    |

### Produkte & Preise

| Methode        | Pfad                    | Zweck                                                             |
| -------------- | ----------------------- | ----------------------------------------------------------------- |
| GET            | `/products?foodId=`     |                                                                   |
| POST           | `/products`             | anlegen (optional mit EAN)                                        |
| GET            | `/products/lookup?ean=` | Open-Food-Facts-Abfrage über `FoodDataProvider`, nicht speichernd |
| PATCH / DELETE | `/products/:id`         |                                                                   |
| GET            | `/products/:id/prices`  | Preishistorie                                                     |
| POST           | `/products/:id/prices`  | Preis erfassen (nur anhängen)                                     |
| GET / POST     | `/stores`               |                                                                   |

### Rezepte

| Methode | Pfad                                                    | Zweck                                                |
| ------- | ------------------------------------------------------- | ---------------------------------------------------- |
| GET     | `/recipes`                                              | Übersicht mit Filtern, siehe unten                   |
| POST    | `/recipes`                                              | anlegen (inkl. Zutaten, Schritte)                    |
| GET     | `/recipes/:id`                                          | Details inkl. aktueller Kennzahlen                   |
| PUT     | `/recipes/:id`                                          | vollständig ersetzen (Editor speichert alles)        |
| DELETE  | `/recipes/:id`                                          | archiviert (`archived_at`)                           |
| POST    | `/recipes/:id/image`                                    | Bild-Upload (multipart)                              |
| GET     | `/recipes/:id/calculate?servings=&strategy=&perMember=` | Live-Berechnung für Portionsrechner                  |
| POST    | `/recipes/:id/cooked`                                   | Kochvorgang protokollieren                           |
| GET     | `/recipes/compare?ids=a,b,c`                            | Nebeneinander-Vergleich                              |
| POST    | `/ingredients/parse`                                    | `{ lines: string[] }` → geparste Zeilen + Kandidaten |
| POST    | `/recipes/import/text`                                  | Rohtext → Entwurf (nicht gespeichert)                |

**Filterparameter für `GET /recipes`** (alle kombinierbar, SDD 5.2):

```
q, category, tag, favorite, diet (vegetarian|vegan|…), strategy,
costPerServingMax, costTotalMax,
kcalMin, kcalMax, proteinMin, carbsMax, fatMax, fiberMin,
timeMax, complete (true = nur vollständig berechnete),
sort (name|costPerServing|kcal|protein|time|proteinPerEuro|lastCooked), dir (asc|desc),
page, pageSize
```

„Vorhandene/fehlende Zutaten“ als Filter folgt in Phase 2 mit der Vorratsverwaltung.

### Dashboard

| Methode | Pfad         | Zweck                                                                                                                                                |
| ------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET     | `/dashboard` | Phase 1: Anzahl Rezepte, Ø Kosten/Portion, Ø Eiweiß/Portion, günstigste & eiweißreichste Rezepte, Rezepte mit unvollständigen Daten, zuletzt gekocht |

### Daten

| Methode | Pfad      | Zweck                                          |
| ------- | --------- | ---------------------------------------------- |
| GET     | `/export` | Komplettexport des Haushalts als JSON (SDD 18) |

---

## 9. Frontend

### 9.1 Seiten

| Route                                      | Inhalt                                                                                                                                                                                                                                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/` Dashboard                              | Kennzahlkacheln, Hinweisliste „Daten unvollständig“ (direkter Link zum Beheben), günstigste/eiweißreichste Rezepte                                                                                                                                                                                    |
| `/rezepte`                                 | Umschaltbar Karten/Tabelle; Filterleiste (auf Mobil als ausklappbares Panel); Filter im URL-Query (teilbar, Zurück-Taste funktioniert)                                                                                                                                                                |
| `/rezepte/[id]`                            | Bild, Beschreibung; **Portionsrechner** (Stepper + Knopf „Für Haushalt“); Zutatenliste mit skalierten Mengen; Schritte; Tab **Kosten** (Tabelle je Zutat mit Preisgrundlage und Datum, Strategie-Umschalter); Tab **Nährwerte** (Makro-Balken, pro Portion / pro Mitglied); Vollständigkeitswarnungen |
| `/rezepte/neu`, `/rezepte/[id]/bearbeiten` | Editor: Stammdaten; Zutaten als mehrzeiliges Textfeld **oder** Zeilenliste → Parser → Zeilen mit Zuordnungs-Chips (grün = sicher, gelb = bitte prüfen, rot = unbekannt); Schritte; Live-Kennzahlen am Rand                                                                                            |
| `/rezepte/vergleich?ids=`                  | 2–4 Rezepte nebeneinander, Balkendiagramm Kosten/Makros                                                                                                                                                                                                                                               |
| `/lebensmittel`                            | Tabelle mit Suche, Kategorie, Filter „unvollständig“                                                                                                                                                                                                                                                  |
| `/lebensmittel/[id]`                       | Stammdaten, Nährwerte mit Quelle, Umrechnungen, Aliase, Produkte mit Preishistorie (Mini-Liniendiagramm), Verwendung in Rezepten                                                                                                                                                                      |
| `/einstellungen`                           | Haushaltsmitglieder mit Portionsfaktor, Standard-Kostenstrategie, Händler, Export                                                                                                                                                                                                                     |

### 9.2 Gestaltung

- Design-Tokens in `styles/tokens.css`: Farben (ruhige Neutraltöne, eine Akzentfarbe), Abstände, Radien, Schriftgrößen; Hell-/Dunkelmodus.
- Zahlen mit `font-variant-numeric: tabular-nums`; Geld immer `1,23 €`, Gewicht `g`; deutsche Formatierung über `Intl.NumberFormat('de-DE')`.
- Unvollständige Werte erkennbar: `≥ 520 kcal` plus Infosymbol mit Begründung; geschätzte Preise kursiv mit Datum im Tooltip.
- Mobil zuerst für Rezeptdetails (wird in der Küche benutzt): große Schrift, Bildschirm bleibt an (Wake Lock API, optional).
- PWA in Phase 1 nur Manifest und Offline-Shell; Offline-Daten folgen mit der Einkaufsliste in Phase 2.

---

## 10. Externe Daten

### 10.1 BLS 4.0 (Grundbestand Lebensmittel)

- **Vor Beginn klären:** Lizenz, Bezugsweg und Dateiformat des BLS 4.0 (Max Rubner-Institut). Es darf nur importiert werden, was die Lizenz für die private Nutzung erlaubt.
- `scripts/import-bls.ts`: liest die Datei, legt `foods` (global, `household_id = null`, `bls_code`) und `food_nutrients` (Quelle `bls_4_0`) an; idempotent (Upsert per `bls_code`).
- Die BLS enthält tausende Einträge, viele davon Zubereitungen. Der Import kennzeichnet **Basis-Lebensmittel** (roh, unverarbeitet) für die Suche bevorzugt, um die Zuordnung nicht zu verwässern.
- Falls die Lizenz nicht passt: Fallback auf eine handgepflegte Startliste von ca. 200 Grundlebensmitteln mit Nährwerten von Verpackungen bzw. Open Food Facts.

### 10.2 Open Food Facts

- Adapter `FoodDataProvider` mit `getProductByBarcode(ean)`, `searchProducts(q)`.
- Nur auf Anfrage (Produkt anlegen per EAN), Antwort wird vom Nutzer bestätigt, dann gespeichert mit Quelle `off` und Abrufdatum.
- Timeout 5 s, Fehler → Formular bleibt manuell nutzbar (SDD 16).
- Eigener User-Agent mit generischem Projektnamen gemäß OFF-Richtlinien; Lizenz ODbL beachten (Namensnennung).

---

## 11. Sicherheit & Betrieb

- `.env.example` mit allen Variablen; echte `.env` in `.gitignore`.
- Erster Benutzer wird per CLI angelegt: `pnpm --filter api create-user` (kein offenes Registrierungsformular).
- Cookies: `httpOnly`, `secure`, `sameSite=lax`; CSRF-Schutz über `sameSite` und Origin-Check bei schreibenden Anfragen.
- Rate-Limit auf `/auth/login` (`@fastify/rate-limit`).
- Upload: nur `image/jpeg|png|webp`, max. 10 MB, EXIF entfernen, auf 1600 px und 400 px (Vorschau) verkleinern.
- Nginx: HTTPS (Let's Encrypt oder bestehender Reverse Proxy), statisches Frontend, `/api` → `api:3000`, `/uploads` → Volume.
- Backups: nächtlicher `pg_dump` + Upload-Ordner, 14 Tage rotierend; Wiederherstellung einmal testen und in `docs/betrieb.md` dokumentieren.

---

## 12. Aufgabenliste für Claude Code

Jede Aufgabe ist einzeln umsetzbar, endet mit grünen Tests und einem Commit. Reihenfolge ist verbindlich, weil spätere Aufgaben auf früheren aufbauen.

### Fundament

**T1 – Repository und Werkzeuge**
pnpm-Monorepo, TypeScript strict, ESLint + Prettier, Vitest, `apps/api`, `apps/web`, `packages/calc`, `packages/shared` als leere Pakete; `docker-compose.dev.yml` mit Postgres 17; `.env.example`; README mit Startanleitung; git init.
_Fertig, wenn:_ `pnpm install && pnpm test && pnpm dev` läuft; Postgres startet per Compose.

**T2 – Einheitenkatalog und Umrechnung (`packages/shared`, `packages/calc`)**
Einheitenkatalog mit Aliassen, `toBase()` gemäß Kap. 4.4, Decimal-Hilfsfunktionen, Formatierungsfunktionen (de-DE).
_Fertig, wenn:_ Tests aus Kap. 6.4 zu Einheiten grün sind.

**T3 – Kosten- und Nährwertberechnung (`packages/calc`)**
`calculateRecipe(input): RecipeCalcResult` mit Skalierung, Nährwerten, allen vier Kostenstrategien inkl. Fallback, abgeleiteten Kennzahlen, Diät-Flags, Issues; Portionsfaktoren pro Mitglied.
_Fertig, wenn:_ alle Tests aus Kap. 6.4 grün, Abdeckung ≥ 95 %.

### Backend

**T4 – Datenbankschema und Migrationen**
Drizzle-Schema für Kap. 5.1–5.6, erste Migration, `pg_trgm`, Stammdaten-Seed (Kategorien, Nährstoffdefinitionen, Nährwertquellen, Rezeptkategorien).
_Fertig, wenn:_ `pnpm db:migrate` auf leerer DB läuft und Integrationstest die Constraints prüft (z. B. `food_nutrients` mit beiden FKs gesetzt wird abgewiesen).

**T5 – API-Grundgerüst und Auth**
Fastify-Server, Config-Validierung, Fehlerformat, Zod-Integration, Session-Auth, Login-Rate-Limit, CLI `create-user`, Healthcheck.
_Fertig, wenn:_ geschützte Route ohne Cookie 401 liefert, Login funktioniert, Integrationstests gegen Test-DB laufen.

**T6 – Haushalt und Mitglieder**
Endpunkte aus Kap. 8 „Auth & Haushalt“.

**T7 – Lebensmittel, Nährwerte, Umrechnungen, Aliase**
CRUD, Trigram-Suche, Unvollständigkeitsfilter, Verwendungsabfrage, Löschschutz.

**T8 – Produkte, Händler, Preise**
CRUD, Preis nur anhängen, Preishistorie; `FoodDataProvider` mit OFF-Adapter und Lookup-Endpunkt (mit Mock in Tests).

**T9 – Rezepte und Kennzahlen**
Rezept-CRUD (PUT ersetzt Zutaten und Schritte transaktional), Modul `metrics`: Daten laden → `calculateRecipe` → `recipe_metrics` schreiben; automatische Neuberechnung bei Änderungen an Rezept, Lebensmittel, Nährwert, Umrechnung, Preis; Endpunkte `calculate`, `compare`, `cooked`; Listen-Endpunkt mit allen Filtern und Sortierungen auf Basis von `recipe_metrics`.
_Fertig, wenn:_ Integrationstest „Preis ändern → Rezeptkosten in Liste aktualisiert“ grün ist; Filterbeispiel aus SDD 5.2 (vegetarisch, ≤ 2,50 €, ≥ 25 g Eiweiß, ≤ 30 min) als Test.

**T10 – Zutaten-Parser**
Parser nach Kap. 7.1, Zuordnung nach 7.2, Alias-Lernen; Endpunkt `/ingredients/parse`.
_Fertig, wenn:_ Testkorpus von ≥ 80 realen deutschen Zutatenzeilen ≥ 90 % korrekt in Menge/Einheit/Name zerlegt.

**T11 – Bild-Upload und Export**

### Frontend

**T12 – Frontend-Grundgerüst**
SvelteKit SPA, Layout mit Navigation (Desktop Seitenleiste, Mobil Tab-Leiste), Design-Tokens, Hell-/Dunkelmodus, typisierter API-Client aus `packages/shared`, Login-Seite, Fehler- und Ladezustände.

**T13 – Lebensmittelverwaltung (UI)**
Liste und Detailseite gemäß Kap. 9.1 inkl. Produkt- und Preiserfassung, EAN-Lookup.

**T14 – Rezepteditor**
Formular, Zutaten-Eingabe mit Parser und Zuordnungs-Chips, „Lebensmittel neu anlegen“ inline, Schritte per Drag-and-drop sortierbar, Live-Kennzahlen.
_Fertig, wenn:_ Ein Rezept mit 10 Zutaten lässt sich aus eingefügtem Text in unter 3 Minuten anlegen (manueller Test, dokumentiert).

**T15 – Rezeptübersicht**
Karten/Tabelle, kombinierbare Filter im URL, Sortierung, Vollständigkeitsmarker.

**T16 – Rezeptdetails und Vergleich**
Portionsrechner (Vorschau über `packages/calc` im Browser, Werte aus Backend), Kosten-Tab, Nährwert-Tab mit Chart.js, Pro-Mitglied-Ansicht, „Gekocht“-Knopf, Vergleichsseite.

**T17 – Dashboard und Einstellungen**

### Daten und Abschluss

**T18 – BLS-Import** (nach Lizenzklärung) bzw. Fallback-Startliste.

**T19 – Text-Import mit Prüfansicht** (Kap. 7.3).

**T20 – Produktionsbetrieb**
`docker-compose.yml`, Nginx-Konfiguration, Backup-Skript, `docs/betrieb.md`; E2E-Test des Abnahmeflusses mit Playwright: Rezept anlegen → für Haushalt (5 Personen) berechnen → mit zweitem Rezept vergleichen.

**T21 – Entwicklungs-Seed**
`scripts/seed-dev.ts` mit ca. 40 Lebensmitteln, Preisen und 10 Rezepten; nur bei `NODE_ENV=development` ausführbar (SDD 4.1: Beispieldaten nur im Entwicklungsmodus). Sinnvoll schon parallel zu T9, damit das Frontend Daten hat.

---

## 13. Offene Entscheidungen

| #   | Frage                                                      | Vorschlag bis zur Entscheidung                                  |
| --- | ---------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | Hosting-Ziel (Homeserver, NAS, VPS)?                       | Docker Compose, unabhängig vom Ziel                             |
| 2   | BLS-4.0-Lizenz und Bezug                                   | Vor T18 klären; Fallback vorhanden                              |
| 3   | Rohgewicht vs. Garzustand                                  | Phase 1: Rohgewichte, Hinweis in der UI; Ertragsfaktoren später |
| 4   | Gemeinsame oder persönliche Logins für Familienmitglieder? | Phase 1: ein Login; Rollenfeld existiert bereits                |
| 5   | Domain/HTTPS                                               | Bestehender Reverse Proxy oder Caddy/Let's Encrypt              |
