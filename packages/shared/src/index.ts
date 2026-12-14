/** Basisdimensionen, in die jede Mengenangabe umgerechnet wird (siehe docs/implementation-plan.md, Kap. 4). */
export type BaseUnit = 'g' | 'ml';

export const BASE_UNITS: readonly BaseUnit[] = ['g', 'ml'];

export * from './units.js';

export * from './domain.js';

export * from './auth.js';
export * from './household.js';
export * from './foods.js';
export * from './products.js';
export * from './recipes.js';
export * from './ingredient-parser.js';
export * from './recipe-text.js';
