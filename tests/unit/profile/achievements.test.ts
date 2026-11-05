import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { achTier, achTiers, unlocksBetween } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';

const def = (id: string) => ACH.find(a => a.id === id)!;

describe('achTier', () => {
  it('Screensaver reaches exactly three tiers at 10, 30 and 60 watched minutes', () => {
    const a = ACH.find(a => a.id === 'screensaver');
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.tiers.map(([seconds]) => seconds / 60)).toEqual([10, 30, 60]);
    for (const [botWatchSeconds, tier] of [[0, 0], [599.9, 0], [600, 1], [1799.9, 1], [1800, 2], [3599.9, 2], [3600, 3], [7200, 3]]) {
      expect(achTier(a, Object.assign(newProfileStats(), { botWatchSeconds }))).toBe(tier);
    }
    const before = achTiers(newProfileStats());
    const unlocked = unlocksBetween(before, Object.assign(newProfileStats(), { botWatchSeconds: 3600 }), 'Ann', false);
    expect(unlocked.map(u => u.sub)).toEqual(['Screensaver · 10 min', 'Screensaver · 30 min', 'Screensaver · 1 h 0 min']);
  });

  it('returns highest reached tier', () => {
    const st = newProfileStats();
    expect(achTier(def('games'), st)).toBe(0);
    st.games = 10; expect(achTier(def('games'), st)).toBe(1);
    st.games = 199; expect(achTier(def('games'), st)).toBe(2);
    st.games = 5000; expect(achTier(def('games'), st)).toBe(4);
  });
});

describe('unlocksBetween', () => {
  it('returns only newly reached tiers; same stats give []', () => {
    const st = newProfileStats();
    const before = achTiers(st);
    st.games = 10; st.wins = 1;
    const u = unlocksBetween(before, st, 'Ann', false);
    expect(u.map(x => x.id)).toEqual(['games', 'wins']);
    expect(u[0]).toMatchObject({ tier: 1, title: 'Warmgespielt', icon: '🏖', sub: 'Spiele · 10' });
    expect(unlocksBetween(achTiers(st), st, 'Ann', false)).toEqual([]);
    const b2 = achTiers(st);
    st.games = 50;
    expect(unlocksBetween(b2, st, 'Ann', false).map(x => x.title)).toEqual(['Stammgast']);
  });
  it('prefixes name, hides secret detail, formats time', () => {
    const st = newProfileStats(); const before = achTiers(st);
    st.secret.owl = 1; st.seconds = 3600;
    const u = unlocksBetween(before, st, 'Ann', true);
    expect(u.find(x => x.id === 'owl')!.sub).toBe('Ann · Geheimer Erfolg freigeschaltet');
    expect(u.find(x => x.id === 'time')!.sub).toBe('Ann · Spielzeit · 1 h 0 min');
  });
});
