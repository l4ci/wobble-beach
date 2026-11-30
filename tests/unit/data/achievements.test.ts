import { describe, expect, it } from 'vitest';
import { ACHIEVEMENT_ICON_IDS } from '../../../src/config/icon-ids';
import { ACH, ownedCounts, setTiers } from '../../../src/data/achievements';
import { ACH_TIERS, SETS_ACHIEVEMENT_TOTAL } from '../../../src/data/achievement-tiers';
import { COSMETIC_SETS, cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { wardrobeOwned } from '../../../src/data/items';
import { t } from '../../../src/i18n';

describe('ACH', () => {
  it('ids are unique', () => {
    const ids = ACH.map(a => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('lists exactly the tier table the server shares, in its order, with its thresholds (#1409)', () => {
    expect(ACH.map(a => a.id)).toEqual(ACH_TIERS.map(a => a.id));
    expect(ACH.map(a => a.tiers.map(x => x[0]))).toEqual(ACH_TIERS.map(a => [...a.thresholds]));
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

describe('sets achievement (#1282)', () => {
  const sets = () => ACH.find(a => a.id === 'sets');
  it('sets: steps are 1, 5 and all; the 5 step stays out while it is not below the total', () => {
    expect(sets(), 'no achievement sets').toBeDefined();
    expect([0, 1, 2, 5, 6, 10].map(n => setTiers(n))).toEqual([[], [1], [1, 2], [1, 5], [1, 5, 6], [1, 5, 10]]);
  });
  it('sets: the steps stay those of the two #1282 sets after #1686, and the last step carries the "all sets" title', () => {
    const a = sets();
    expect(a, 'no achievement sets').toBeDefined();
    // A new step pays gold: moving the steps with the set count is the maintainer's economy call, not #1686's.
    expect(COSMETIC_SETS.length).toBeGreaterThan(SETS_ACHIEVEMENT_TOTAL);
    expect(a!.tiers.map(([n]) => n)).toEqual(setTiers(SETS_ACHIEVEMENT_TOTAL));
    expect(setTiers(SETS_ACHIEVEMENT_TOTAL)).toEqual([1, 2]);
    expect(a!.tiers.map(([, title]) => title)).toEqual([t('ach.sets.t0'), t('ach.sets.t2')]);
    expect(a!.val({} as never, { wardrobe: 7, sets: 2 })).toBe(2);
  });
  it('sets: ownedCounts reads paid cosmetics and complete sets from one inventory', () => {
    const santa = cosmeticSetById('santa')!.items;
    expect(ownedCounts([])).toEqual({ wardrobe: 0, sets: 0 });
    expect(ownedCounts([...santa])).toEqual({ wardrobe: wardrobeOwned([...santa]), sets: 1 });
    expect(ownedCounts(santa.slice(1)).sets).toBe(0);
  });
});
