# MyFood

Persönliches Kochbuch und Ernährungs- und Einkaufsmanagement für einen Haushalt.
Konzept und Plan: [docs/implementation-plan.md](docs/implementation-plan.md)

## Voraussetzungen

- Node.js 22 oder neuer
- pnpm 11 (`corepack enable`)
- Docker (für die Entwicklungsdatenbank)

## Start

```bash
pnpm install
cp .env.example .env
pnpm db:up
pnpm db:migrate
pnpm --filter @myfood/api create-user --email du@example.com --name "Dein Name"
pnpm dev
```

- API: http://127.0.0.1:3000/api/v1/health
- Web: http://localhost:5173

## Befehle

| Befehl           | Zweck                                   |
| ---------------- | --------------------------------------- |
| `pnpm dev`       | API und Web im Entwicklungsmodus        |
| `pnpm test`      | Alle Tests (Vitest)                     |
| `pnpm typecheck` | TypeScript- und Svelte-Prüfung          |
| `pnpm lint`      | ESLint                                  |
| `pnpm build`     | Produktions-Build aller Pakete          |
| `pnpm test:e2e`  | Abnahmefluss im Browser (Playwright)    |
| `pnpm seed:dev`  | Beispieldaten (nur Entwicklung)         |
| `pnpm db:up`     | Postgres 17 für die Entwicklung starten |
| `pnpm db:down`   | Postgres stoppen (Daten bleiben)        |

Das Passwort fragt `create-user` verdeckt ab (für Skripte: Umgebungsvariable `MYFOOD_PASSWORD`).
Eine öffentliche Registrierung gibt es nicht.

`pnpm test` braucht eine laufende Datenbank (`pnpm db:up`): Die Datenbanktests legen
automatisch die Datenbank `myfood_test` an und wenden die Migrationen darauf an.

## Produktion

Docker Compose, HTTPS, Backups und Updates: [docs/betrieb.md](docs/betrieb.md).

## Struktur

- `apps/api`: Fastify-Backend
- `apps/web`: SvelteKit-Frontend (SPA)
- `packages/calc`: reine Berechnungslogik für Kosten und Nährwerte, ohne I/O
- `packages/shared`: gemeinsame Typen und Konstanten
