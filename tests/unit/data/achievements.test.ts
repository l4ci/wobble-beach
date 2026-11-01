import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';

describe('ACH', () => {
  it('ids are unique', () => {
    const ids = ACH.map(a => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('every tier list is ascending', () => {
    for (const a of ACH) {
      const t = a.tiers.map(x => x[0]);
      expect(t, a.id).toEqual([...t].sort((x, y) => x - y));
    }
  });
  it('hidden count is 8', () => {
    expect(ACH.filter(a => a.hidden).length).toBe(8);
  });
});
