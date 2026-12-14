import type { z } from 'zod';

/** Validiert Eingaben mit einem Zod-Schema; bei Fehlern entsteht ein 400 VALIDATION_ERROR. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  return schema.parse(data);
}
