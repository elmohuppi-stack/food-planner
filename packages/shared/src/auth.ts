import { z } from 'zod';
import { COST_STRATEGIES } from './domain.js';

export const MIN_PASSWORD_LENGTH = 12;

export const loginBodySchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(1024),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const authUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string().nullable(),
  role: z.enum(['owner', 'member', 'viewer']),
});

export const authHouseholdSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  defaultCostStrategy: z.enum(COST_STRATEGIES),
});

/** Antwort von POST /auth/login und GET /auth/me */
export const meResponseSchema = z.object({
  user: authUserSchema,
  household: authHouseholdSchema,
});
export type MeResponse = z.infer<typeof meResponseSchema>;

/** Einheitliches Fehlerformat aller API-Antworten */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
