/** Antworttypen der API, soweit das Frontend sie braucht. Eingaben validiert `packages/shared`. */
import type { CostStrategy, DietFlag, MeResponse, Member, NutrientCode } from '@myfood/shared';

export type { CostStrategy, DietFlag, MeResponse, Member, NutrientCode };

export interface Household {
  id: string;
  name: string;
  defaultCostStrategy: CostStrategy;
}
