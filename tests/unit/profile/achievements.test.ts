import { describe, expect, it } from 'vitest';
import { ACH, ownedCounts } from '../../../src/data/achievements';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { FREE_ITEMS } from '../../../src/data/items';
import { t } from '../../../src/i18n';
import { normProfile } from '../../../src/storage/profile-codec';
import { achStatus, achTier, achTiers, filterAchievements, unlocksBetween, type AchFilter } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';

const def = (id: string) => ACH.find(a => a.id === id)!;

describe('achTier', () => {
  it('Screensaver reaches exactly three tiers at 10, 30 and 60 watched minutes', () => {
    const a = def('screensaver');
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
    expect(u[0]).toMatchObject({ tier: 1, title: 'Warmgespielt', icon: 'achievement:ball', sub: 'Spiele · 10' });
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

describe('filterAchievements', () => {
  const st = Object.assign(newProfileStats(), { games: 5000, wins: 1 });
  const ids = (filter: AchFilter) => filterAchievements(ACH, filter, st).map(a => a.id);

  it('keeps the whole catalogue in its order for All', () => {
    expect(ids('all')).toEqual(ACH.map(a => a.id));
  });

  it('splits the catalogue into completed, in progress and locked without overlap', () => {
    const parts = [ids('done'), ids('progress'), ids('locked')];
    expect(parts.flat().sort()).toEqual(ACH.map(a => a.id).sort());
    expect(parts[0]).toContain('games');      // every tier reached
    expect(parts[1]).toContain('wins');       // first tier reached, more to go
    expect(parts[2]).toContain('replays');    // nothing reached
    expect(parts[2]).toContain('sun');        // hidden and undiscovered counts as locked
  });

  it('reads the status from the reached tiers', () => {
    expect(achStatus(def('games'), st)).toBe('done');
    expect(achStatus(def('wins'), st)).toBe('progress');
    expect(achStatus(def('replays'), st)).toBe('locked');
  });
});

describe('sets achievement (#1282)', () => {
  const NONE = { wardrobe: 0, sets: 0 };
  it('sets: going from 0 to 2 complete sets of 2 unlocks "1 set" and then "all sets"', () => {
    const st = newProfileStats();
    const u = unlocksBetween(achTiers(st, NONE), st, 'Ann', false, { wardrobe: 0, sets: 2 }).filter(x => x.id === 'sets');
    expect(u.map(x => [x.tier, x.title])).toEqual([[1, t('ach.sets.t0')], [2, t('ach.sets.t2')]]);
    expect(achStatus(def('sets'), st, { wardrobe: 0, sets: 2 })).toBe('done');
    expect(achStatus(def('sets'), st, { wardrobe: 0, sets: 1 })).toBe('progress');
  });
  it('sets: a stored profile that already owns every Santa part counts one set on load, with no migration', () => {
    const stored = JSON.parse(JSON.stringify({ id: 'p1', name: 'Ann', inventory: [...FREE_ITEMS, ...cosmeticSetById('santa')!.items] })) as unknown;
    const p = normProfile(stored, () => 'new')!;
    expect(achTier(def('sets'), newProfileStats(), ownedCounts(p.inventory))).toBe(1);
  });
});
