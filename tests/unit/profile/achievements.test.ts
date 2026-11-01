import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { achTier, checkAchievements } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/profile/model';

const mk = (): Profile => ({ id: 'x', name: 'Ann', color: 'Orange', device: 'auto', ball: 'random', country: 'DE', stats: newProfileStats(), skin: { id: 'bumps', parts: [] }, ach: {} });
const def = (id: string) => ACH.find(a => a.id === id)!;

describe('achTier', () => {
  it('returns highest reached tier', () => {
    const st = newProfileStats();
    expect(achTier(def('games'), st)).toBe(0);
    st.games = 10; expect(achTier(def('games'), st)).toBe(1);
    st.games = 199; expect(achTier(def('games'), st)).toBe(2);
    st.games = 5000; expect(achTier(def('games'), st)).toBe(4);
  });
});

describe('checkAchievements', () => {
  it('returns only newly unlocked (and writes p.ach)', () => {
    const p = mk(); p.stats.games = 10; p.stats.wins = 1;
    const u = checkAchievements(p, false);
    expect(u.map(x => x.id)).toEqual(['games', 'wins']);
    expect(u[0]).toMatchObject({ tier: 1, title: 'Warmgespielt', icon: '🏖', sub: 'Spiele · 10' });
    expect(p.ach).toEqual({ games: 1, wins: 1 });
    expect(checkAchievements(p, false)).toEqual([]);
    p.stats.games = 50;
    expect(checkAchievements(p, false).map(x => x.title)).toEqual(['Stammgast']);
  });
  it('prefixes name, hides secret detail, formats time', () => {
    const p = mk(); p.stats.secret.owl = 1; p.stats.seconds = 3600;
    const u = checkAchievements(p, true);
    expect(u.find(x => x.id === 'owl')!.sub).toBe('Ann · Geheimer Erfolg freigeschaltet');
    expect(u.find(x => x.id === 'time')!.sub).toBe('Ann · Spielzeit · 1 h 0 min');
  });
});
