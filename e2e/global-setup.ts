import { execFileSync } from 'node:child_process';

const dbUrl = process.env.E2E_DATABASE_URL!;
const root = new URL('..', import.meta.url).pathname;

/** Frische E2E-Datenbank: migrieren, Startliste importieren, Benutzer und Preise anlegen. */
export default function setup() {
  execFileSync('pnpm', ['--filter', '@myfood/api', 'exec', 'tsx', 'src/cli/prepare-e2e.ts'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: dbUrl, MYFOOD_PASSWORD: process.env.E2E_PASSWORD },
  });
}
