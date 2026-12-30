import { describe, expect, it } from 'vitest';
import { newProfileStats } from '../../../src/profile/model';
import { activateQuests } from '../../../src/profile/quest-model';
import { levelRewards } from '../../../src/profile/economy';
import { FIRST_WIN_GOLD } from '../../../src/data/economy';
import { KvRepository, type KeyValueStore } from '../../../src/storage/kv-repository';
import { TabSafeRepository } from '../../../src/storage/tab-safe-repository';
import { AccountRepository } from '../../../src/storage/account-repository';
import { mergeTabProfile, mergeTabStats } from '../../../src/storage/tab-merge';
import { normProfile } from '../../../src/storage/profile-codec';
import type { Profile, ProfileStats } from '../../../src/config/types';
import type { QuestState } from '../../../src/config/quests';

const stats = (over: Partial<ProfileStats> = {}): ProfileStats => ({ ...newProfileStats(), ...over });
const profile = (id: string, over: Partial<Profile> = {}): Profile => ({ ...normProfile({ id, name: id }, () => id)!, ...over });

function browser(seed: Record<string, string> = {}) {
  const map = new Map(Object.entries(seed));
  const kv: KeyValueStore = { keys: () => [...map.keys()], get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
  let ids = 0;
  return { map, kv, tab: () => new TabSafeRepository(new KvRepository(kv, () => `new-${++ids}`), kv), read: (id: string) => JSON.parse(map.get(`bv.stats.${id}`)!) as ProfileStats };
}
/** Two tabs that both loaded the same save. */
async function twoTabs(st = stats({ games: 10, wins: 6, gold: 100, goldEarned: 2000, xp: 50 }), profiles = [profile('a')]) {
  const b = browser({ 'bv.identities': JSON.stringify(profiles), 'bv.activeProfile': 'a', 'bv.stats.a': JSON.stringify(st), 'bv.streak.1': '{"cur":2,"best":4}' });
  const open = async () => {
    const repo = b.tab(), loaded = await repo.loadProfiles();
    return { repo, profiles: loaded.profiles, stats: await repo.loadStats('a'), streak: await repo.loadStreak(1) };
  };
  return { ...b, old: await open(), other: await open() };
}

describe('a guest save in two tabs', () => {
  it('adds the result of an old tab to the newer stored statistics, once', async () => {
    const { old, other, read } = await twoTabs();
    Object.assign(other.stats, { games: 30, wins: 20, gold: 600, xp: 900 });
    await other.repo.saveStats('a', other.stats);
    old.stats.games++; old.stats.losses++; old.stats.gold += 5; old.stats.xp += 10;
    expect(await old.repo.saveStats('a', old.stats)).toEqual({ ok: true });
    expect(read('a')).toMatchObject({ games: 31, wins: 20, losses: 1, gold: 605, xp: 910 });
    expect(old.stats).toEqual(read('a'));
    await old.repo.saveStats('a', old.stats);
    other.stats.games++;
    await other.repo.saveStats('a', other.stats);
    expect(read('a')).toMatchObject({ games: 32, gold: 605 });
  });

  it('keeps the unsaved result of a tab whose write failed or that only took the other save in', async () => {
    const { old, other, read } = await twoTabs();
    other.stats.gold += 500; await other.repo.saveStats('a', other.stats);
    old.stats.gold += 7;
    expect(old.repo.takeIn({ profiles: old.profiles, stats: { a: old.stats }, streaks: {} })).toBe(true);
    expect(old.stats.gold).toBe(607);
    expect(read('a').gold).toBe(600);
    expect(old.repo.takeIn({ profiles: old.profiles, stats: { a: old.stats }, streaks: {} })).toBe(false);
    other.stats.gold -= 50; await other.repo.saveStats('a', other.stats);
    await old.repo.saveStats('a', old.stats);
    expect(read('a').gold).toBe(557);
  });

  it('never takes its own write for one of another tab when saves overlap without a browser lock', async () => {
    const { old, other, read } = await twoTabs();
    const saves = [1, 2, 3].map(() => { other.stats.games++; return other.repo.saveStats('a', other.stats); });
    await Promise.all(saves);
    old.stats.games++;
    await Promise.all([old.repo.saveStats('a', old.stats), old.repo.saveStats('a', old.stats)]);
    expect(read('a').games).toBe(14);
  });

  it('writes the save of a single tab as it is', async () => {
    const { old, map } = await twoTabs();
    old.stats.gold = 3; old.stats.games = 0;
    await old.repo.saveStats('a', old.stats);
    expect(map.get('bv.stats.a')).toBe(JSON.stringify(old.stats));
  });

  it('continues or ends the stored bot streak', async () => {
    const { old, other, map } = await twoTabs();
    Object.assign(other.streak, { cur: 5, best: 5 }); await other.repo.saveStreak(1, other.streak);
    Object.assign(old.streak, { cur: 3 }); await old.repo.saveStreak(1, old.streak);
    expect(JSON.parse(map.get('bv.streak.1')!)).toEqual({ cur: 6, best: 6 });
    Object.assign(other.streak, { cur: 0 }); await other.repo.saveStreak(1, other.streak);
    expect(JSON.parse(map.get('bv.streak.1')!)).toEqual({ cur: 0, best: 6 });
  });

  it('keeps the bot streak another tab started when both opened before the first one', async () => {
    const b = browser(), a = b.tab(), late = b.tab(), mine = await a.loadStreak(1), theirs = await late.loadStreak(1);
    Object.assign(mine, { cur: 5, best: 5 }); await a.saveStreak(1, mine);
    Object.assign(theirs, { cur: 1, best: 1 }); await late.saveStreak(1, theirs);
    expect(JSON.parse(b.map.get('bv.streak.1')!)).toEqual({ cur: 6, best: 6 });
  });

  it('keeps the first profile of each of two tabs that opened without a save', async () => {
    const b = browser(), a = b.tab(), late = b.tab();
    await a.loadProfiles(); await late.loadProfiles();
    const mine = [profile('a')], theirs = [profile('b')], st = stats({ games: 5 });
    await a.saveProfiles(mine, 'a'); await a.saveStats('a', st);
    await late.saveProfiles(theirs, 'b'); await late.saveStats('b', stats());
    st.games++; await a.saveStats('a', st); await a.saveProfiles(mine, 'a');
    expect((JSON.parse(b.map.get('bv.identities')!) as Profile[]).map(p => p.id).sort()).toEqual(['a', 'b']);
    expect(b.read('a').games).toBe(6);
  });

  describe('beside a tab of a version that does not merge', () => {
    const played = { games: 30, wins: 20, losses: 5, xp: 900, gold: 600, goldEarned: 3000, streak: 4, bestStreak: 7, rewardLevel: 5 };
    /** What the old version writes: its own memory from before, plus one match. */
    const oldWrite = JSON.stringify(stats({ games: 11, wins: 7, gold: 105, goldEarned: 2005, xp: 60 }));

    it('keeps the higher totals and adds only what was played since', async () => {
      const { other, map, read } = await twoTabs();
      Object.assign(other.stats, played); await other.repo.saveStats('a', other.stats);
      map.set('bv.stats.a', oldWrite);
      other.repo.takeIn({ profiles: [], stats: { a: other.stats }, streaks: {} });
      expect(other.stats).toMatchObject(played);
      other.stats.games++; other.stats.gold += 5; other.stats.goldEarned! += 5;
      await other.repo.saveStats('a', other.stats);
      expect(read('a')).toMatchObject({ ...played, games: 31, gold: 605, goldEarned: 3005 });
    });

    it('counts the restored totals once when two new tabs are open', async () => {
      const { old: second, other: first, map, read } = await twoTabs();
      const look = (tab: typeof first) => tab.repo.takeIn({ profiles: [], stats: { a: tab.stats }, streaks: {} });
      Object.assign(first.stats, played); await first.repo.saveStats('a', first.stats); look(second);
      map.set('bv.stats.a', oldWrite); look(first); look(second);
      first.stats.games++; await first.repo.saveStats('a', first.stats); look(second);
      second.stats.games++; await second.repo.saveStats('a', second.stats); look(first);
      expect(read('a')).toMatchObject({ ...played, games: 32 });
      expect(first.stats).toEqual(read('a'));
    });

    it('still takes in less gold when the other tab bought something', async () => {
      const { old, other, read } = await twoTabs();
      other.stats.gold -= 60; await other.repo.saveStats('a', other.stats);
      old.stats.games++; await old.repo.saveStats('a', old.stats);
      expect(read('a')).toMatchObject({ gold: 40, games: 11 });
    });
  });

  it('ends the run of the other tab with a loss at streak 0', async () => {
    const lost = mergeTabStats(stats({ losses: 1 }), stats({ losses: 2 }), stats({ losses: 1, streak: 5, bestStreak: 5, rewardStreak: 5 }));
    expect(lost).toMatchObject({ streak: 0, bestStreak: 5, rewardStreak: 0 });
    const idle = mergeTabStats(stats(), stats({ games: 1, wins: 1 }), stats({ streak: 5, rewardStreak: 5 }));
    expect(idle).toMatchObject({ streak: 5, rewardStreak: 5 });
    // A lost Bonus Run match counts a loss and leaves the streak as it is.
    expect(mergeTabStats(stats({ streak: 2 }), stats({ streak: 2, losses: 1 }), stats({ streak: 5 })).streak).toBe(5);

    const b = browser({ 'bv.streak.1': '{"cur":0,"best":4}' }), a = b.tab(), other = b.tab(), mine = await a.loadStreak(1), theirs = await other.loadStreak(1);
    Object.assign(theirs, { cur: 5, best: 5 }); await other.saveStreak(1, theirs);
    await a.saveStreak(1, mine);
    expect(JSON.parse(b.map.get('bv.streak.1')!)).toEqual({ cur: 0, best: 5 });
  });

  it('keeps the items, the name and the profiles of both tabs, also in the save after', async () => {
    const { old, other, map } = await twoTabs();
    other.profiles[0]!.inventory.push('cap'); other.profiles[0]!.name = 'Other'; other.profiles.push(profile('b'));
    await other.repo.saveProfiles(other.profiles, 'a');
    old.profiles[0]!.country = 'DE'; old.profiles[0]!.inventory.push('cowboyhat');
    for (let i = 0; i < 2; i++) await old.repo.saveProfiles(old.profiles, 'a');
    const list = JSON.parse(map.get('bv.identities')!) as Profile[];
    expect(list.map(p => p.id)).toEqual(['a', 'b']);
    expect(list[0]).toMatchObject({ name: 'Other', country: 'DE' });
    expect(list[0]!.inventory).toEqual(expect.arrayContaining(['cap', 'cowboyhat']));
    expect(old.profiles).toHaveLength(1);
    expect(old.profiles[0]!.name).toBe('Other');
  });

  it('does not bring back a profile that another tab deleted', async () => {
    const { old, other, map } = await twoTabs(undefined, [profile('a'), profile('b')]);
    await other.repo.saveProfiles(other.profiles.filter(p => p.id !== 'a'), 'b'); await other.repo.deleteStats('a');
    old.stats.games++; await old.repo.saveStats('a', old.stats);
    old.profiles[0]!.name = 'Late';
    for (let i = 0; i < 2; i++) await old.repo.saveProfiles(old.profiles, 'a');
    expect((JSON.parse(map.get('bv.identities')!) as Profile[]).map(p => p.id)).toEqual(['b']);
    expect(map.get('bv.activeProfile')).toBe('b');
    expect(map.has('bv.stats.a')).toBe(false);
  });
});

describe('with accounts', () => {
  const caps = { hasFine: true, hasCoarse: false, hasTilt: false };
  async function accountTabs() {
    const b = await twoTabs();
    const open = async () => {
      const guest = b.tab();
      const repo = new AccountRepository({ guest, kv: b.kv, exclusive: fn => fn(), genId: () => 'gen', onWrite: () => {} });
      expect(await repo.initializeInputs(caps)).toEqual({ ok: true });
      const { profiles } = await repo.loadProfiles();
      return { guest, repo, profiles, stats: await repo.loadStats('a') };
    };
    return { ...b, old: await open(), other: await open() };
  }

  it('adds up two guest tabs through the account repository', async () => {
    const { old, other, read } = await accountTabs();
    other.stats.games += 3; expect(await other.repo.saveStats('a', other.stats)).toEqual({ ok: true });
    old.stats.games++; expect(await old.repo.saveStats('a', old.stats)).toEqual({ ok: true });
    expect(read('a').games).toBe(14);
  });

  it('never writes a guest result after the other tab signed in', async () => {
    const { old, other, read, map } = await accountTabs();
    const capture = await other.repo.capture();
    expect(await other.repo.activate({ accountId: 'acc', collection: capture.collection, revision: 1, deviceToken: 'device', capture, transferPreferences: true })).toBe(true);
    const guest = read('a'), root = map.get('bv.accounts.v1');
    old.stats.games++;
    expect(old.repo.playsGuest()).toBe(false);
    expect((await old.repo.saveStats('a', old.stats)).ok).toBe(false);
    expect(read('a')).toEqual(guest);
    expect(map.get('bv.accounts.v1')).toBe(root);
  });

  it('counts a result once that was saved while a choice between two saves was open', async () => {
    const { other: tab, read } = await accountTabs();
    const capture = await tab.repo.capture();
    expect(await tab.repo.stageSelection('acc', capture, [])).toBe('created');
    expect(tab.repo.playsGuest()).toBe(false);
    tab.stats.games++; expect(await tab.repo.saveStats('a', tab.stats)).toEqual({ ok: true });
    expect(await tab.repo.disableCloud()).toBe(true);   // the choice is dropped: its copy becomes the guest save again
    expect(read('a').games).toBe(11);
    tab.stats.games++; expect(await tab.repo.saveStats('a', tab.stats)).toEqual({ ok: true });
    expect(read('a').games).toBe(12);
  });
});

describe('mergeTabStats', () => {
  it('pays a level and the first win once when both tabs paid them', () => {
    const paid = levelRewards(1, 2).gold + FIRST_WIN_GOLD, base = stats({ gold: 10 });
    const won = (gold: number) => stats({ gold: 10 + gold + paid, goldEarned: gold + paid, rewardLevel: 2, firstWinGold: true });
    expect(mergeTabStats(base, won(20), won(30))).toMatchObject({ gold: 60 + paid, goldEarned: 50 + paid, rewardLevel: 2, firstWinGold: true });
  });
  it('lets a loss end the run and keeps records and marks', () => {
    const base = stats({ streak: 2, bestStreak: 2 });
    const mine = stats({ streak: 0, bestStreak: 2, longestRally: 9, secret: { owl: 1, zero: 1 } }), stored = stats({ streak: 5, bestStreak: 5, longestRally: 4, secret: { owl: 1, zero: 2 } });
    expect(mergeTabStats(base, mine, stored)).toMatchObject({ streak: 0, bestStreak: 5, longestRally: 9, secret: { owl: 1, zero: 3 } });
    expect(mergeTabStats(base, { ...mine, streak: 3 }, stored)).toMatchObject({ streak: 6, bestStreak: 6 });
  });
  it('spends the gold of both tabs, never below zero', () => {
    expect(mergeTabStats(stats({ gold: 100 }), stats({ gold: 20 }), stats({ gold: 70 })).gold).toBe(0);
    expect(mergeTabStats(stats({ gold: 100 }), stats({ gold: 90 }), stats({ gold: 70 })).gold).toBe(60);
  });

  const board = (now: string, previous?: QuestState): QuestState =>
    activateQuests(previous, { profileId: 'a', now: Date.parse(now), zone: 'Europe/Berlin', inventory: { colors: [], items: [], balls: [] }, intentional: false }).state;
  const edit = (s: QuestState, change: (q: QuestState['daily']['quests'][number]) => void): QuestState => { const out = structuredClone(s); change(out.daily.quests[0]!); return out; };
  it('adds quest progress of both tabs on the same day', () => {
    const base = board('2026-12-14T10:00:00Z');
    base.daily.quests[0]!.target = 1000;
    const quests = mergeTabStats(stats({ quests: base }), stats({ quests: edit(base, q => { q.progress = 1; }) }), stats({ quests: edit(base, q => { q.progress = 2; }) })).quests as QuestState | undefined;
    expect([2, 3]).toContain(quests!.daily.quests[0]!.progress);
  });
  it('pays a quest once that both tabs claimed', () => {
    const base = board('2026-12-14T10:00:00Z'), q0 = base.daily.quests[0]!;
    const claimed = stats({ gold: q0.gold, quests: edit(base, q => { q.progress = q.target; if (q.distinct) q.distinct = []; q.receipt = `quest:${q.id}`; }) });
    const merged = mergeTabStats(stats({ quests: base }), claimed, claimed);
    expect(merged.gold).toBe(q0.gold);
    expect((merged.quests as QuestState).daily.quests[0]!.receipt).toBe(`quest:${q0.id}`);
  });
  it('keeps the newer board whichever tab drew it', () => {
    const monday = board('2026-12-14T10:00:00Z'), tuesday = board('2026-12-15T10:00:00Z', monday);
    for (const [mine, stored] of [[tuesday, monday], [monday, tuesday]]) {
      expect((mergeTabStats(stats({ quests: monday }), stats({ quests: mine }), stats({ quests: stored })).quests as QuestState).daily.key).toBe('2026-12-15');
    }
  });
});

it('mergeTabProfile keeps an own set of each tab', () => {
  const set = (color: string) => ({ skin: { id: 'bumps', parts: [] }, color, ball: 'classic' }) as unknown as NonNullable<Profile['outfits']>[number];
  const merged = mergeTabProfile(profile('a'), profile('a', { outfits: [null, set('Blau')] }), profile('a', { outfits: [set('Gold')] }));
  expect(merged.outfits).toEqual([set('Gold'), set('Blau')]);
});
