import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { seedReferenceData } from '../../src/db/seed.js';
import { foodNutrients, foods, foodUnitConversions } from '../../src/db/schema/index.js';
import {
  importBlsRows,
  importStarterFoods,
  looksBasic,
  parseBlsText,
} from '../../src/modules/food-data/import.js';
import { STARTER_FOODS } from '../../src/modules/food-data/starter-foods.js';
import { openTestDb } from './test-db.js';

const { db, sql: pg } = openTestDb();
beforeEach(async () => {
  await db.execute(sql`truncate table households, foods cascade`);
  await seedReferenceData(db);
});
afterAll(() => pg.end());

describe('Startliste', () => {
  it('ist in sich stimmig', () => {
    const names = STARTER_FOODS.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    for (const f of STARTER_FOODS) {
      const [kcal, p, c, fat] = f.n;
      // Atwater-Plausibilität: Kalorien grob passend zu den Makros (Wasser/Salz/Backpulver ausgenommen)
      if (kcal > 0 && f.n[7] < 20) {
        const est = 4 * p + 4 * c + 9 * fat;
        expect(Math.abs(kcal - est), f.name).toBeLessThan(Math.max(40, est * 0.35));
      }
      expect(p + c + fat, f.name).toBeLessThanOrEqual(100.5);
    }
  });

  it('legt globale Basis-Lebensmittel mit Nährwerten an und ist idempotent', async () => {
    const first = await importStarterFoods(db);
    expect(first.created).toBe(STARTER_FOODS.length);
    const again = await importStarterFoods(db);
    expect(again).toEqual({ created: 0, updated: 0, skipped: STARTER_FOODS.length });
    const [quark] = await db.select().from(foods).where(eq(foods.name, 'Magerquark'));
    expect(quark).toMatchObject({ householdId: null, isBasic: true, baseUnit: 'g' });
    const n = await db.select().from(foodNutrients).where(eq(foodNutrients.foodId, quark!.id));
    expect(n).toHaveLength(8);
    expect(
      await db.select().from(foodUnitConversions).where(eq(foodUnitConversions.foodId, quark!.id)),
    ).toHaveLength(1);
  });
});

describe('BLS-Import', () => {
  const csv =
    'SBLS;name_d;ENERC;PROT625;CHO;FAT;FIBT\nB100000;Apfel roh;"52,0";0,3;11,4;;2,4\nB100100;Apfel gekocht;50;0,3;11;0,3;2\n;ohne Code;1;1;1;1;1\n';

  it('liest CSV mit Dezimalkomma; leere Felder bleiben unbekannt', () => {
    const { rows, ignored } = parseBlsText(csv);
    expect(ignored).toBe(1);
    expect(rows[0]).toEqual({
      code: 'B100000',
      name: 'Apfel roh',
      nutrients: { energy_kcal: 52, protein: 0.3, carbs: 11.4, fiber: 2.4 },
    });
  });

  it('meldet fehlende Spalten verständlich', () => {
    expect(() => parseBlsText('a;b\n1;2')).toThrow(/Spalten/);
  });

  it('erkennt Zubereitungen', () => {
    expect(looksBasic('B100000', 'Apfel roh')).toBe(true);
    expect(looksBasic('B100000', 'Kartoffel gekocht')).toBe(false);
  });

  it('upsertet per Code ohne Duplikate', async () => {
    const { rows } = parseBlsText(csv);
    expect(await importBlsRows(db, rows)).toEqual({ created: 2, updated: 0, skipped: 0 });
    const changed = rows.map((r) => ({ ...r, nutrients: { ...r.nutrients, energy_kcal: 99 } }));
    expect(await importBlsRows(db, changed)).toEqual({ created: 0, updated: 2, skipped: 0 });
    expect(await db.select().from(foods)).toHaveLength(2);
    const kcal = await db
      .select()
      .from(foodNutrients)
      .where(eq(foodNutrients.nutrientCode, 'energy_kcal'));
    expect(kcal.map((k) => Number(k.per100))).toEqual([99, 99]);
  });
});
