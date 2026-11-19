import { describe, expect, it } from 'vitest';
import { ACHIEVEMENT_ICON_IDS } from '../../../src/config/icon-ids';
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
  it('counts rematch, house rules, newsreader and polyglot from the secret record; polyglot is hidden (#940)', () => {
    const by = (id: string) => ACH.find(a => a.id === id)!;
    const st = { secret: { rematch: 1, houserules: 1, newsread: 1, polyglot: 1 } } as never;
    for (const id of ['rematch', 'houserules', 'newsreader', 'polyglot']) expect(by(id), id).toBeDefined();
    expect(by('polyglot').hidden).toBe(true);
    expect(['rematch', 'houserules', 'newsreader', 'polyglot'].map(id => by(id).tiers.map(x => x[0]))).toEqual([[1], [1], [1], [1]]);
    expect(['rematch', 'houserules', 'newsreader', 'polyglot'].map(id => by(id).val(st))).toEqual([1, 1, 1, 1]);
    expect(['rematch', 'houserules', 'newsreader', 'polyglot'].map(id => by(id).val({} as never))).toEqual([0, 0, 0, 0]);
  });
});

it('every achievement supplies a drawing id, including hidden unlocks', () => {
  for (const a of ACH) expect(ACHIEVEMENT_ICON_IDS, a.id).toContain(a.ic);
});
