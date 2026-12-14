import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDb } from '../db/client.js';
import { seedReferenceData } from '../db/seed.js';
import { importBlsRows, importStarterFoods, parseBlsText } from '../modules/food-data/import.js';

const USAGE = `Lebensmittel importieren

  pnpm --filter @myfood/api import-foods --starter
      Legt die mitgelieferte Startliste (ca. 70 Grundlebensmittel, gerundete Richtwerte) an.

  pnpm --filter @myfood/api import-foods --bls <datei.csv>
      Liest eine selbst bezogene BLS-4.0-Datei (CSV/TSV mit Kopfzeile SBLS, name_d, ENERC, PROT625, ...).
      Die Datei liegt NICHT im Repository: die BLS-Lizenz vorher prüfen (docs/betrieb.md).

Beides ist idempotent und ändert keine eigenen Lebensmittel.`;

async function main() {
  const { values } = parseArgs({
    options: {
      starter: { type: 'boolean' },
      bls: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || (!values.starter && !values.bls)) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL fehlt.');
  const { db, sql } = createDb(url, { max: 1 });
  try {
    await seedReferenceData(db);
    if (values.starter) {
      const r = await importStarterFoods(db);
      console.log(`Startliste: ${r.created} angelegt, ${r.skipped} bereits vorhanden.`);
    }
    if (values.bls) {
      const { rows, ignored } = parseBlsText(await readFile(values.bls, 'utf8'));
      const r = await importBlsRows(db, rows);
      console.log(
        `BLS: ${r.created} angelegt, ${r.updated} aktualisiert, ${ignored} Zeilen ignoriert.`,
      );
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
