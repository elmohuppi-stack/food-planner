import {
  createMemberBodySchema,
  updateHouseholdBodySchema,
  updateMemberBodySchema,
  type Member,
  type MembersResponse,
} from '@myfood/shared';
import { and, asc, eq, max, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.js';
import { householdMembers, households } from '../../db/schema/index.js';
import { forbidden, notFound } from '../../errors.js';
import { parse } from '../../plugins/validate.js';

type MemberRow = typeof householdMembers.$inferSelect;

const toMember = (row: MemberRow): Member => ({
  id: row.id,
  name: row.name,
  portionFactor: Number(row.portionFactor),
  sortOrder: row.sortOrder,
  active: row.active,
});

/** Summe in Hundertsteln, damit 1,0 + 0,8 + 0,6 exakt 2,4 ergibt statt 2,4000000000000004 */
const sumFactors = (members: Member[]) =>
  members.filter((m) => m.active).reduce((s, m) => s + Math.round(m.portionFactor * 100), 0) / 100;

const idParams = (req: FastifyRequest) => {
  const { id } = req.params as { id: string };
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
};

/** Schreibzugriff haben Inhaber und Mitglieder, nicht Betrachter. */
function requireWriter(req: FastifyRequest) {
  if (req.auth!.user.role === 'viewer') throw forbidden('Betrachter dürfen nichts ändern.');
}

export function registerHousehold(app: FastifyInstance, { db }: { db: Db }) {
  const householdId = (req: FastifyRequest) => req.auth!.household.id;

  async function listMembers(hid: string): Promise<MembersResponse> {
    const rows = await db
      .select()
      .from(householdMembers)
      .where(eq(householdMembers.householdId, hid))
      .orderBy(asc(householdMembers.sortOrder), asc(householdMembers.createdAt));
    const members = rows.map(toMember);
    return { members, totalPortions: sumFactors(members) };
  }

  app.get('/api/v1/household', async (req) => {
    const { id, name, defaultCostStrategy } = req.auth!.household;
    return { id, name, defaultCostStrategy };
  });

  // Haushaltseinstellungen ändert nur der Inhaber.
  app.patch('/api/v1/household', async (req) => {
    if (req.auth!.user.role !== 'owner') throw forbidden('Nur der Inhaber ändert den Haushalt.');
    const body = parse(updateHouseholdBodySchema, req.body);
    const [row] = await db
      .update(households)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(households.id, householdId(req)))
      .returning();
    return {
      id: row!.id,
      name: row!.name,
      defaultCostStrategy: row!.defaultCostStrategy,
    };
  });

  app.get('/api/v1/household/members', async (req) => listMembers(householdId(req)));

  app.post('/api/v1/household/members', async (req, reply) => {
    requireWriter(req);
    const body = parse(createMemberBodySchema, req.body);
    const hid = householdId(req);
    let sortOrder = body.sortOrder;
    if (sortOrder === undefined) {
      const [m] = await db
        .select({ value: max(householdMembers.sortOrder) })
        .from(householdMembers)
        .where(eq(householdMembers.householdId, hid));
      sortOrder = (m?.value ?? -1) + 1;
    }
    const [row] = await db
      .insert(householdMembers)
      .values({
        householdId: hid,
        name: body.name,
        portionFactor: body.portionFactor.toFixed(2),
        sortOrder,
        active: body.active,
      })
      .returning();
    return reply.status(201).send(toMember(row!));
  });

  app.patch('/api/v1/household/members/:id', async (req) => {
    requireWriter(req);
    const id = idParams(req);
    if (!id) throw notFound('Mitglied');
    const { portionFactor, ...rest } = parse(updateMemberBodySchema, req.body);
    const [row] = await db
      .update(householdMembers)
      .set({
        ...rest,
        ...(portionFactor === undefined ? {} : { portionFactor: portionFactor.toFixed(2) }),
        updatedAt: sql`now()`,
      })
      .where(and(eq(householdMembers.id, id), eq(householdMembers.householdId, householdId(req))))
      .returning();
    if (!row) throw notFound('Mitglied');
    return toMember(row);
  });

  app.delete('/api/v1/household/members/:id', async (req, reply) => {
    requireWriter(req);
    const id = idParams(req);
    if (!id) throw notFound('Mitglied');
    const rows = await db
      .delete(householdMembers)
      .where(and(eq(householdMembers.id, id), eq(householdMembers.householdId, householdId(req))))
      .returning({ id: householdMembers.id });
    if (rows.length === 0) throw notFound('Mitglied');
    return reply.status(204).send();
  });
}
