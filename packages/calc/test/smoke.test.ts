import { describe, expect, it } from 'vitest';
import { BASE_UNITS } from '../src/index.js';

describe('calc workspace', () => {
  it('uses the shared base units', () => {
    expect(BASE_UNITS).toEqual(['g', 'ml']);
  });
});
