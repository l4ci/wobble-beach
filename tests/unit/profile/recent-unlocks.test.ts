import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { orderAchievements, recentFirst } from '../../../src/profile/achievements';
import { createRecentUnlocks } from '../../../src/profile/recent-unlocks';
import { newProfileStats } from '../../../src/profile/model';

const ids = (list: readonly { id: string }[]) => list.map(a => a.id);

describe('createRecentUnlocks', () => {
  it('keeps the newest first, per profile, and moves a repeat to the front', () => {
    const r = createRecentUnlocks();
    expect(r.ids('a')).toEqual([]);
    r.record('a', ['games']); r.record('a', ['wins', 'time']); r.record('b', ['owl']);
    expect(r.ids('a')).toEqual(['wins', 'time', 'games']);
    r.record('a', ['games']);
    expect(r.ids('a')).toEqual(['games', 'wins', 'time']);
    expect(r.ids('b')).toEqual(['owl']);
  });
  it('ignores an empty batch and duplicates inside one batch', () => {
    const r = createRecentUnlocks();
    r.record('a', []); r.record('a', ['wins', 'wins']);
    expect(r.ids('a')).toEqual(['wins']);
  });
});

describe('recentFirst', () => {
  it('puts recent ones first in the given order and groups the rest', () => {
    const st = newProfileStats(); st.games = 10; st.wins = 1;
    const out = ids(recentFirst(ACH, ['wins', 'games'], st));
    expect(out.slice(0, 2)).toEqual(['wins', 'games']);
    expect(out.slice(2)).toEqual(ids(ACH.filter(a => a.id !== 'wins' && a.id !== 'games' && !a.hidden)).concat(ids(ACH.filter(a => a.hidden))));
  });
  it('groups the catalogue without recent ids and drops unknown ids', () => {
    const st = newProfileStats();
    expect(ids(recentFirst(ACH, [], st))).toEqual(ids(ACH.filter(a => !a.hidden)).concat(ids(ACH.filter(a => a.hidden))));
    expect(ids(recentFirst(ACH, ['nope'], st))).toEqual(ids(recentFirst(ACH, [], st)));
  });
  it('never moves a hidden achievement that is still locked', () => {
    const st = newProfileStats();
    expect(ids(recentFirst(ACH, ['turtle'], st))).toEqual(ids(recentFirst(ACH, [], st)));
    st.secret = { turtle: 1 };
    expect(ids(recentFirst(ACH, ['turtle'], st))[0]).toBe('turtle');
  });
});


describe('2319 achievement ordering', () => {
  const subset = (...names: string[]) => names.map(id => ACH.find(a => a.id === id)!);
  it('orders claimable, progress, complete, untouched and undiscovered groups', () => {
    const st = { ...newProfileStats(), wins: 1, games: 1000, points: 50, secret: { sun: 9 }, achClaims: { games: 4 } };
    expect(ids(orderAchievements(subset('sun', 'touches', 'games', 'points', 'wins'), st)))
      .toEqual(['wins', 'points', 'games', 'touches', 'sun']);
  });
  it('uses normalized progress within the next tier interval and catalogue ties', () => {
    const st = { ...newProfileStats(), games: 30, wins: 10, points: 50, achClaims: { games: 1, wins: 1 } };
    // games: (30-10)/(50-10)=.5; wins: (10-1)/(20-1)<.5; points: 50/100=.5.
    expect(ids(orderAchievements(subset('wins', 'games', 'points'), st))).toEqual(['games', 'points', 'wins']);
  });
  it('keeps catalogue ties in claimable, completed, untouched and hidden groups', () => {
    const defs = subset('wins', 'games', 'points', 'touches', 'sun', 'post');
    const st = { ...newProfileStats(), wins: 500, games: 1000 };
    expect(ids(orderAchievements(defs, st))).toEqual(ids(defs));
    st.achClaims = { wins: 4, games: 4 };
    expect(ids(orderAchievements(defs, st))).toEqual(ids(defs));
  });
  it('counts inventory progress, claimed tiers and reached tiers at zero interval progress', () => {
    const st = { ...newProfileStats(), games: 10, goldEarned: 100370, achClaims: { games: 1, goldearned: 4 } };
    expect(ids(orderAchievements(subset('touches', 'goldearned', 'games', 'wardrobe'), st, { wardrobe: 4, sets: 0 })))
      .toEqual(['wardrobe', 'games', 'goldearned', 'touches']);
  });
  it('uses confirmed reward ceilings and treats pending tiers as unclaimable', () => {
    const st = { ...newProfileStats(), games: 40, wins: 1 };
    const defs = subset('games', 'wins');
    expect(ids(orderAchievements(defs, st, { wardrobe: 0, sets: 0 }, { wins: 1 }))).toEqual(['wins', 'games']);
    expect(ids(orderAchievements(defs, st, { wardrobe: 0, sets: 0 }, null))).toEqual(['games', 'wins']);
  });
  it('returns a new list without mutating definitions, stats or recent ids', () => {
    const defs = Object.freeze(subset('games', 'wins'));
    const st = Object.freeze({ ...newProfileStats(), wins: 1 });
    const recent = Object.freeze(['wins']);
    expect(ids(recentFirst(defs, recent, st))).toEqual(['wins', 'games']);
    expect(ids(defs)).toEqual(['games', 'wins']);
    expect(st.wins).toBe(1);
    expect(recent).toEqual(['wins']);
  });
  it('keeps session recent first, followed by grouping, without revealing partial hidden progress', () => {
    const st = { ...newProfileStats(), wins: 1, points: 50, secret: { sun: 9 } };
    expect(ids(recentFirst(subset('sun', 'games', 'points', 'wins'), ['sun', 'games', 'games', 'unknown'], st)))
      .toEqual(['games', 'wins', 'points', 'sun']);
  });
});
