import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { recentFirst } from '../../../src/profile/achievements';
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
  it('puts recent ones first in the given order and keeps the rest in catalogue order', () => {
    const st = newProfileStats(); st.games = 10; st.wins = 1;
    const out = ids(recentFirst(ACH, ['wins', 'games'], st));
    expect(out.slice(0, 2)).toEqual(['wins', 'games']);
    expect(out.slice(2)).toEqual(ids(ACH).filter(id => id !== 'wins' && id !== 'games'));
  });
  it('returns the catalogue unchanged without recent ids and drops unknown ids', () => {
    const st = newProfileStats();
    expect(ids(recentFirst(ACH, [], st))).toEqual(ids(ACH));
    expect(ids(recentFirst(ACH, ['nope'], st))).toEqual(ids(ACH));
  });
  it('never moves a hidden achievement that is still locked', () => {
    const st = newProfileStats();
    expect(ids(recentFirst(ACH, ['turtle'], st))).toEqual(ids(ACH));
    st.secret = { turtle: 1 };
    expect(ids(recentFirst(ACH, ['turtle'], st))[0]).toBe('turtle');
  });
});
