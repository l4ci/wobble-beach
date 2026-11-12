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
  it('counts reactions, replays and logo-ball clicks from the secret record, so old stats stay unchanged (#938)', () => {
    const by = (id: string) => ACH.find(a => a.id === id)!;
    const st = { secret: { reactions: 100, replays: 3, logoball: 1 } } as never;
    expect(by('reactions').tiers.map(x => x[0])).toEqual([10, 100, 500, 2000]);
    expect(by('replays').tiers.map(x => x[0])).toEqual([1, 10, 50, 200]);
    expect(by('logoball').tiers.map(x => x[0])).toEqual([1]);
    expect(by('logoball').hidden).toBe(true);
    expect([by('reactions').val(st), by('replays').val(st), by('logoball').val(st)]).toEqual([100, 3, 1]);
    expect(by('reactions').val({} as never)).toBe(0);
  });
});
