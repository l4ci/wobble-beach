import { describe, expect, it } from 'vitest';
import { ACH, ownedCounts } from '../../../src/data/achievements';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { FREE_ITEMS } from '../../../src/data/items';
import { normProfile } from '../../../src/storage/profile-codec';
import { achClaimed, achOpenGold, achStatus, achTier, claimAchievement, filterAchievements, mutateWithUnlocks, type AchievementMutation, type AchFilter } from '../../../src/profile/achievements';
import { buy, shopItems } from '../../../src/profile/shop';
import { DEFAULT_BALL } from '../../../src/data/balls';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import { achievementRow } from '../../../src/ui/components/achievement-row';

const def = (id: string) => ACH.find(a => a.id === id)!;
const NONE = { wardrobe: 0, sets: 0 };
const context = (st = newProfileStats(), overrides: Partial<AchievementMutation> = {}): AchievementMutation =>
  ({ stats: () => st, owned: () => NONE, name: 'Ann', withName: false, ...overrides });

describe('achTier', () => {
  it('Screensaver reaches exactly three tiers at 10, 30 and 60 watched minutes', () => {
    const a = def('screensaver');
    expect(a.tiers.map(([seconds]) => seconds / 60)).toEqual([10, 30, 60]);
    for (const [botWatchSeconds, tier] of [[0, 0], [599.9, 0], [600, 1], [1799.9, 1], [1800, 2], [3599.9, 2], [3600, 3], [7200, 3]]) {
      expect(achTier(a, Object.assign(newProfileStats(), { botWatchSeconds }))).toBe(tier);
    }
    const { unlocks: unlocked } = mutateWithUnlocks(context(), st => { st.botWatchSeconds = 3600; });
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

describe('mutateWithUnlocks', () => {
  it('returns the mutation result and only newly reached tiers, in catalogue order', () => {
    const c = context();
    const { result, unlocks } = mutateWithUnlocks(c, st => { st.wins = 1; st.games = 10; return 42; });
    expect(result).toBe(42);
    expect(unlocks.map(x => x.id)).toEqual(['games', 'wins']);
    expect(unlocks[0]).toMatchObject({ tier: 1, title: 'Warmgespielt', icon: 'achievement:ball', sub: 'Spiele · 10' });
    expect(mutateWithUnlocks(c, () => {}).unlocks).toEqual([]);
    expect(mutateWithUnlocks(c, st => { st.games = 50; }).unlocks.map(x => x.title)).toEqual(['Stammgast']);
  });

  it('prefixes name, hides secret detail, formats time and carries claimable tier gold', () => {
    const { unlocks } = mutateWithUnlocks(context(undefined, { withName: true }), st => {
      st.secret.owl = 1; st.seconds = 3600; st.games = 199; st.goldEarned = 500;
    });
    expect(unlocks.find(x => x.id === 'owl')!.sub).toBe('Ann · Geheimer Erfolg freigeschaltet');
    expect(unlocks.find(x => x.id === 'time')!.sub).toBe('Ann · Spielzeit · 1 h 0 min');
    expect(unlocks.filter(u => u.id === 'games').map(u => u.gold)).toEqual([20, 50]);
    expect(unlocks.find(u => u.id === 'goldearned')?.gold).toBe(20);
  });

  it('a real purchase completing a set returns its crossed tier once', () => {
    const santa = cosmeticSetById('santa')!.items;
    const p: Profile = { id: 'p', name: 'Ann', color: 'Blau', device: 'auto', ball: DEFAULT_BALL, ballEquipmentVersion: 2,
      country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: [...FREE_ITEMS, ...santa.slice(0, -1)] };
    const st = Object.assign(newProfileStats(), { gold: 100000, goldEarned: 100000 });
    const c = context(st, { owned: () => ownedCounts(p.inventory) });
    const { unlocks } = mutateWithUnlocks(c, stats => buy(p, stats, santa[santa.length - 1]!, ['christmas']));
    expect(unlocks).toEqual([expect.objectContaining({ id: 'sets', tier: 1, title: def('sets').tiers[0]![1], gold: 20 })]);
    expect(mutateWithUnlocks(c, () => {}).unlocks).toEqual([]);
  });

  it('reads wardrobe ownership before and after the mutation, without re-announcing existing collection tiers', () => {
    const inventory = [...FREE_ITEMS, ...shopItems().slice(0, 4).map(i => i.id)];
    expect(ownedCounts(inventory).wardrobe).toBe(4);
    const c = context(undefined, { owned: () => ownedCounts(inventory) });
    const { unlocks } = mutateWithUnlocks(c, () => { inventory.push('headband:gold'); });
    expect(unlocks.map(u => u.id)).toEqual(['wardrobe']);
    expect(mutateWithUnlocks(c, st => { st.games = 10; }).unlocks.map(u => u.id)).toEqual(['games']);
  });

  it('waits for an async mutation and reads its current stats document', async () => {
    let st = newProfileStats();
    let resolve!: (gold: number) => void;
    const claim = new Promise<number>(done => { resolve = done; });
    const pending = mutateWithUnlocks(context(st, { stats: () => st }), () => claim);
    st = Object.assign(newProfileStats(), { goldEarned: 500 });
    resolve(50);
    const { result, unlocks } = await pending;
    expect(result).toBe(50);
    expect(unlocks.map(u => u.id)).toEqual(['goldearned']);
  });

  it('does not re-read a deleted stats document after a claim returns zero', async () => {
    let st: ReturnType<typeof newProfileStats> | undefined = newProfileStats();
    const c = context(st, { stats: () => {
      if (!st) throw new Error('profile deleted');
      return st;
    } });
    const pending = mutateWithUnlocks(c, async () => { st = undefined; return 0; }, gold => gold > 0);
    await expect(pending).resolves.toEqual({ result: 0, unlocks: [] });
  });

  it('propagates a failed async mutation without diffing it', async () => {
    let reads = 0;
    const c = context(undefined, { owned: () => { reads++; return NONE; } });
    await expect(mutateWithUnlocks(c, async () => { throw new Error('save failed'); })).rejects.toThrow('save failed');
    expect(reads).toBe(1);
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
  const owning = (sets: number) => ({ wardrobe: 0, sets });
  const claimedOld = (step: number) => ({ ...newProfileStats(), achClaims: { sets: step } });

  it('sets: going from 0 to 50 complete sets unlocks all four steps at once', () => {
    const st = newProfileStats();
    let owned = NONE;
    const { unlocks } = mutateWithUnlocks(context(st, { owned: () => owned }), () => { owned = owning(50); });
    expect(unlocks.filter(x => x.id === 'sets').map(x => [x.tier, x.title, x.gold]))
      .toEqual([20, 50, 100, 200].map((gold, i) => [i + 1, def('sets').tiers[i]![1], gold]));
    expect(claimAchievement(st, 'sets', owning(50))).toBe(370);
    expect(achStatus(def('sets'), st, owning(50))).toBe('done');
    expect(achStatus(def('sets'), st, owning(49))).toBe('progress');
  });
  it('sets: the old step at 2 sets, claimed, stays reached and claimed, and pays nothing again (#3166)', () => {
    const st = claimedOld(2);
    for (const sets of [2, 4, 5, 19]) {
      expect(achTier(def('sets'), st, owning(sets)), `${sets} sets`).toBe(2);
      expect(achOpenGold(def('sets'), st, owning(sets)), `${sets} sets`).toBe(0);
    }
    expect(achClaimed(def('sets'), st)).toBe(2);
    expect(claimAchievement(st, 'sets', owning(5))).toBe(0);
    expect(st.gold).toBe(newProfileStats().gold);
    // The next steps pay as for everyone, each once.
    expect(claimAchievement(st, 'sets', owning(20))).toBe(100);
    expect(claimAchievement(st, 'sets', owning(50))).toBe(200);
    expect(st.achClaims).toEqual({ sets: 4 });
  });
  it('sets: the claimed old step raises no unlock notice on the way to 5 sets', () => {
    let owned = owning(4);
    const { unlocks } = mutateWithUnlocks(context(claimedOld(2), { owned: () => owned }), () => { owned = owning(5); });
    expect(unlocks.filter(x => x.id === 'sets')).toEqual([]);
  });
  it('sets: the old step 1, claimed, is today\'s step 1; step 2 is still open at 5 sets', () => {
    const st = claimedOld(1);
    expect(achOpenGold(def('sets'), st, owning(2))).toBe(0);
    expect(claimAchievement(st, 'sets', owning(5))).toBe(50);
  });
  it('sets: a claim from another profile of the account does not lift a profile without 2 sets', () => {
    expect(achTier(def('sets'), claimedOld(2), owning(0))).toBe(0);
    expect(achTier(def('sets'), claimedOld(2), owning(1))).toBe(1);
  });
  it('sets: an unclaimed old step 2 waits for 5 sets', () => {
    expect(achTier(def('sets'), newProfileStats(), owning(4))).toBe(1);
    expect(achOpenGold(def('sets'), newProfileStats(), owning(4))).toBe(20);
  });
  it('sets: the row of a kept step shows an empty bar towards 20 sets, not a negative one', () => {
    const row = achievementRow(def('sets'), claimedOld(2), owning(3));
    expect(row).toContain('3 / 20');
    expect(row).toContain('width:0%');
  });
  it('sets: a stored profile that already owns every Santa part counts one set on load, with no migration', () => {
    const stored = JSON.parse(JSON.stringify({ id: 'p1', name: 'Ann', inventory: [...FREE_ITEMS, ...cosmeticSetById('santa')!.items] })) as unknown;
    const p = normProfile(stored, () => 'new')!;
    expect(achTier(def('sets'), newProfileStats(), ownedCounts(p.inventory))).toBe(1);
  });
});
