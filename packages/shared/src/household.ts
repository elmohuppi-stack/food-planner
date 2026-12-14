import { z } from 'zod';
import { COST_STRATEGIES } from './domain.js';

/** Portionsfaktor: Anteil einer Standardportion, z. B. 1 für Erwachsene, 0,6 für Kinder */
export const MIN_PORTION_FACTOR = 0.1;
export const MAX_PORTION_FACTOR = 3;

const portionFactor = z.number().min(MIN_PORTION_FACTOR).max(MAX_PORTION_FACTOR);
const memberName = z.string().trim().min(1).max(80);

export const householdSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  defaultCostStrategy: z.enum(COST_STRATEGIES),
});

export const updateHouseholdBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    defaultCostStrategy: z.enum(COST_STRATEGIES),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Mindestens ein Feld angeben.' });
export type UpdateHouseholdBody = z.infer<typeof updateHouseholdBodySchema>;

export const memberSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  portionFactor: z.number(),
  sortOrder: z.number().int(),
  active: z.boolean(),
});
export type Member = z.infer<typeof memberSchema>;

export const createMemberBodySchema = z.object({
  name: memberName,
  portionFactor: portionFactor.default(1),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  active: z.boolean().default(true),
});
export type CreateMemberBody = z.input<typeof createMemberBodySchema>;

export const updateMemberBodySchema = z
  .object({
    name: memberName,
    portionFactor,
    sortOrder: z.number().int().min(0).max(1000),
    active: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Mindestens ein Feld angeben.' });
export type UpdateMemberBody = z.infer<typeof updateMemberBodySchema>;

/** Antwort von GET /household/members: Mitglieder und die daraus folgende Portionssumme */
export const membersResponseSchema = z.object({
  members: z.array(memberSchema),
  /** Summe der Faktoren aktiver Mitglieder = Zielportionen für „Für den Haushalt kochen“ */
  totalPortions: z.number(),
});
export type MembersResponse = z.infer<typeof membersResponseSchema>;
