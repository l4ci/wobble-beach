import { describe, expect, it } from 'vitest';
import { settleGame, type Outcome } from '../../../src/profile/settle';
import { newProfileStats } from '../../../src/profile/model';
import { hasAfkReceipt } from '../../../src/profile/stats';
import type { MatchResult } from '../../../src/profile/stats';
import { levelSegments, type Award } from '../../../src/profile/economy';
import { cardHtml } from '../../../src/ui/components/award-presenter';
import type { MatchStats } from '../../../src/sim/types';
import { FREE_ITEMS, itemById } from '../../../src/data/items';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { shopItems } from '../../../src/profile/shop';

const ST: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
const BASE: Award = { gold: 100, xp: 100, goldPoints: 60, goldSets: 30, goldGame: 10 };
const result = (o: Partial<Omit<MatchResult, 'hour'>> = {}): Omit<MatchResult, 'hour'> =>
  ({ winner: 0, score: [15, 10], points: [15, 10], sets: [1, 0], stats: ST, maxDeficit: [0, 0], playSeconds: 60, level: 2, mode: 'bot', turbo: false, setsMode: 1, ...o });
const game = (o: Partial<Omit<MatchResult, 'hour'>> = {}, side: 0 | 1 = 0): Outcome => ({ kind: 'game', name: 'Ann', side, result: result(o), base: BASE, full: true });
const afk = (winner: 0 | 1, side: 0 | 1 = 0): Outcome => ({ kind: 'afk', name: 'Ann', side, winner, points: [8, 3], stats: ST, playSeconds: 30, base: BASE, receiptId: 'r1', full: true });
const forfeit = (winner: 0 | 1, side: 0 | 1 = 0): Outcome => ({ kind: 'forfeit', name: 'Ann', side, winner, full: true });
const hour = { hour: 12, inventory: [] as string[] };

describe('settleGame game', () => {
  it('doubles the match and streak, keeps the extra visible and pays level gold only once', () => {
    const st = newProfileStats(); st.rewardStreak = 1;
    const weekend = { ...hour, weekendFactor: 2 };
    const { award, view } = settleGame(st, game(), weekend);
    expect(award).toMatchObject({ xp: 240, gold: 240 });
    expect(view).toMatchObject({ weekendExtraXp: 120, weekendExtraGold: 120, streakExtraXp: 20, streakExtraGold: 20, levelGold: 40 });
    expect(st).toMatchObject({ xp: 240, gold: 380, goldEarned: 380, rewardStreak: 2, rewardLevel: 2 });
  });
  it('a bot win pays base times the streak boost, scales the card by the bot factor and moves the streak', () => {
    const st = newProfileStats(); st.rewardStreak = 1;
    const { award, view, unlocks } = settleGame(st, game(), hour);
    expect(award).toMatchObject({ xp: 120, gold: 120 });   // 2nd win pays 1.2x
    expect(st).toMatchObject({ games: 1, wins: 1, xp: award!.xp, gold: award!.gold + 140, rewardStreak: 2 });   // +100 first-win and +40 level 2 gold: 120 xp reaches level 2
    expect(view).toMatchObject({ name: 'Ann', xpBefore: 0, xpAfter: award!.xp, goldFactor: 1.5, streakCount: 2, streakTenths: 12 });
    expect(unlocks.length).toBeGreaterThan(0);   // first game, first win
  });
  it('a loss pays the base without boost and resets the streak', () => {
    const st = newProfileStats(); st.rewardStreak = 3;
    const { award, view } = settleGame(st, game({ winner: 1 }), hour);
    expect(award).toEqual(BASE); expect(st.rewardStreak).toBe(0); expect(view).not.toHaveProperty('streakCount');
  });
  it('a 2p game takes no part in the reward streak and pays no boost; the toasts name the profile', () => {
    const st = newProfileStats();
    const { award, unlocks } = settleGame(st, game({ mode: '2p' }), hour);
    expect(award).toEqual(BASE); expect(st.rewardStreak).toBeUndefined();
    expect(unlocks.every(u => u.sub.startsWith('Ann · '))).toBe(true);
  });
  it('the factor applies in bot mode only', () => {
    expect(settleGame(newProfileStats(), game({ mode: 'online', level: 2 }), hour).view!.goldFactor).toBe(1);
    expect(settleGame(newProfileStats(), game({ mode: 'bot', level: 0 }), hour).view!.goldFactor).toBe(0.5);
  });
  it('the hour comes from the context (owl secret)', () => {
    const st = newProfileStats(); settleGame(st, game(), { hour: 3, inventory: [] });
    expect(st.secret?.owl).toBe(1);
  });
});

describe('unpaid bot settlement #2440 #2443', () => {
  it('counts no stats, achievement progress or rewards, then pays every eligible bonus on the next paid win', () => {
    const st = { ...newProfileStats(), xp: 1550, gold: 7, goldEarned: 9, rewardLevel: 4, rewardStreak: 1 };
    const before = structuredClone(st);
    const inventory = ['bumps'];
    const ctx = { hour: 3, inventory, weekendFactor: 2, unpaid: true };
    const unpaid = settleGame(st, game(), ctx);
    expect(unpaid.award).toBeNull(); expect(unpaid.view).toBeNull();
    // #2443: the server credits nothing for an unverified match, so the local stats behind the achievements stay unchanged.
    expect(st).toEqual(before);
    expect(inventory).toEqual(['bumps']);
    expect(unpaid.unlocks).toEqual([]);

    const paid = settleGame(st, game(), { ...ctx, unpaid: false });
    expect(paid.view).toMatchObject({ xp: 240, gold: 240, streakCount: 2, firstWinGold: 100, levelGold: 100, levelItems: ['headband:gold'] });
    expect(st).toMatchObject({ games: 1, wins: 1, streak: 1, points: 15, xp: 1790, gold: 447, goldEarned: 449, rewardLevel: 5, rewardStreak: 2, firstWinGold: true, secret: { owl: 1 } });
    expect(st.botWins[2]).toBe(1);
    expect(paid.unlocks.length).toBeGreaterThan(0);
  });
  it('an unpaid loss counts nothing and leaves the reward streak intact', () => {
    const st = { ...newProfileStats(), rewardStreak: 3, goldEarned: 9 };
    settleGame(st, game({ winner: 1 }), { hour: 12, inventory: [], unpaid: true });
    expect(st).toMatchObject({ games: 0, losses: 0, rewardStreak: 3, xp: 0, gold: 0, goldEarned: 9 });
  });
});

describe('settleGame afk', () => {
  it('a win pays the boosted base, shows goldFactor 1, records the receipt and never names the profile', () => {
    const st = newProfileStats();
    const { award, view, unlocks } = settleGame(st, afk(0), hour);
    expect(award).toEqual(BASE);   // first win: multiplier 1.0, no extra
    expect(view).toMatchObject({ goldFactor: 1, streakCount: 1, streakTenths: 10, xpBefore: 0 });
    expect(view).not.toHaveProperty('streakExtraXp');
    expect(hasAfkReceipt(st, 'r1')).toBe(true);
    expect(st).toMatchObject({ games: 1, wins: 1, points: 8, pointsAgainst: 3, rewardStreak: 1 });
    expect(unlocks.every(u => !u.sub.includes('Ann'))).toBe(true);
  });
  it('a loss pays the base and resets the streak', () => {
    const st = newProfileStats(); st.rewardStreak = 5;
    const { award } = settleGame(st, afk(1), hour);
    expect(award).toEqual(BASE); expect(st).toMatchObject({ losses: 1, rewardStreak: 0 });
  });
});

describe('settleGame forfeit', () => {
  it('a weekend forfeit still pays no match or bonus reward', () => {
    const st = newProfileStats();
    const settled = settleGame(st, forfeit(0), { ...hour, weekendFactor: 2 });
    expect(settled.award).toBeNull();
    expect(settled.view).toBeNull();
    expect(st).toMatchObject({ gold: 0, xp: 0 });
  });
  it('records the game and pays no award, card or receipt', () => {
    const st = newProfileStats();
    const r = settleGame(st, forfeit(0), hour);
    expect(r.award).toBeNull(); expect(r.view).toBeNull();
    expect(st).toMatchObject({ games: 1, wins: 1, xp: 0, gold: 0 });
  });
  it('the loser loses the streak, the winner advances it', () => {
    const loser = newProfileStats(), winner = newProfileStats(); loser.rewardStreak = 4; winner.rewardStreak = 4;
    settleGame(loser, forfeit(1), hour); settleGame(winner, forfeit(0), hour);
    expect(loser.rewardStreak).toBe(0); expect(winner.rewardStreak).toBe(5);
  });
  it('toasts the tiers its stats cross, without naming the profile', () => {
    const st = newProfileStats();
    const { unlocks, award } = settleGame(st, forfeit(0), hour);
    expect(unlocks.length).toBeGreaterThan(0);
    expect(unlocks.every(u => !u.sub.startsWith('Ann · '))).toBe(true);
    expect(award).toBeNull();
  });
});

describe('settleGame level rewards', () => {
  const lvl = (xp: number) => { const st = newProfileStats(); st.xp = xp; return st; };
  it('a level-up adds the level gold and sets rewardLevel', () => {
    const st = lvl(50); st.rewardLevel = 1;
    const { view } = settleGame(st, game({ mode: '2p' }), hour);   // BASE pays 100 xp: 50 -> 150 is level 2
    expect(view).toMatchObject({ levelGold: 40 });
    expect(st).toMatchObject({ gold: 140, goldEarned: 140, rewardLevel: 2 });
  });
  it('a profile at level 6 without rewardLevel is paid levels 2 to 6 one time', () => {
    const st = lvl(2500);   // level 6 starts at 2500
    const first = settleGame(st, game({ mode: '2p' }), hour);
    expect(first.view!.levelGold).toBe(40 + 60 + 80 + 100 + 120);
    expect(st.rewardLevel).toBe(6);
    const goldAfter = st.gold;
    const second = settleGame(st, game({ mode: '2p' }), hour);
    expect(second.view).not.toHaveProperty('levelGold');
    expect(st.gold).toBe(goldAfter + BASE.gold);
  });
  it.each([30, 40])('keeps already paid level-%i double gold and pays a newly crossed level once', level => {
    const st = lvl(100 * (level - 1) ** 2);
    Object.assign(st, { gold: 9000, goldEarned: 9000, rewardLevel: level });
    const o = { ...game({ mode: '2p' }), base: { gold: 0, xp: 0 } };
    expect(settleGame(st, o, { hour: 12, inventory: [] }).view).not.toHaveProperty('levelGold');
    expect(st).toMatchObject({ gold: 9000, goldEarned: 9000, rewardLevel: level });
    st.xp = 100 * level ** 2;
    expect(settleGame(st, o, { hour: 12, inventory: [] }).view?.levelGold).toBe(20 * (level + 1));
    expect(settleGame(st, o, { hour: 12, inventory: [] }).view).not.toHaveProperty('levelGold');
  });
  it('rewardLevel above the current level pays nothing and does not go down', () => {
    const st = lvl(0); st.rewardLevel = 9;
    const { view } = settleGame(st, game({ mode: '2p' }), hour);
    expect(view).not.toHaveProperty('levelGold'); expect(st.rewardLevel).toBe(9);
  });
});

describe('settleGame milestone items', () => {
  const at = (xp: number, rewardLevel?: number) => { const st = newProfileStats(); st.xp = xp; if (rewardLevel) st.rewardLevel = rewardLevel; return st; };
  it.each([['game', () => game({ mode: '2p' })], ['afk', () => afk(0)]] as const)('%s defers seasonal items, keeps level gold and catches up once when the season returns', (_kind, outcome) => {
    const item = itemById('headband:gold')!;
    const previous = item.season;
    item.season = 'halloween';
    try {
      const st = at(1550, 4), inventory = ['bumps'];
      const outside = settleGame(st, outcome(), { hour: 12, inventory, seasons: ['winter'] });
      expect(inventory).toEqual(['bumps']);
      expect(outside.view).not.toHaveProperty('levelItems');
      expect(outside.view?.levelGold).toBe(100);
      expect(st).toMatchObject({ gold: BASE.gold + 100, rewardLevel: 5 });

      const active = settleGame(st, outcome(), { hour: 12, inventory, seasons: ['halloween'] });
      expect(active.view?.levelItems).toEqual(['headband:gold']);
      expect(active.view).not.toHaveProperty('levelGold');
      const again = settleGame(st, outcome(), { hour: 12, inventory, seasons: ['halloween'] });
      expect(again.view).not.toHaveProperty('levelItems');
      expect(inventory.filter(id => id === 'headband:gold')).toHaveLength(1);

      settleGame(st, outcome(), { hour: 12, inventory });
      expect(inventory).toContain('headband:gold');
    } finally {
      if (previous === undefined) delete item.season;
      else item.season = previous;
    }
  });
  it('sets: a set completed before this game is not announced by the next settlement (#1282)', () => {
    const inventory = [...FREE_ITEMS, ...cosmeticSetById('santa')!.items];
    expect(settleGame(newProfileStats(), game(), { hour: 12, inventory }).unlocks.map(u => u.id)).not.toContain('sets');
  });
  it.each([['game', () => game()], ['afk', () => afk(0)]] as const)('%s announces a collector tier crossed by a milestone grant only once', (_kind, outcome) => {
    const st = at(1550, 4), inventory = [...FREE_ITEMS, ...shopItems().slice(0, 4).map(i => i.id)];

    const first = settleGame(st, outcome(), { hour: 12, inventory });

    expect(first.view?.levelItems).toEqual(['headband:gold']);
    expect(first.unlocks).toContainEqual(expect.objectContaining({ id: 'wardrobe', tier: 1 }));
    const again = settleGame(st, outcome(), { hour: 12, inventory });
    expect(again.unlocks.filter(u => u.id === 'wardrobe')).toEqual([]);
  });
  it.each([[15, 'cap:gold'], [25, 'wizard:gold'], [35, 'crown:gold']] as const)('reaching level %i grants its hat and the result card names the new level', (level, id) => {
    const xp = 100 * (level - 1) ** 2;
    const st = at(xp - 50, level - 1), inventory = ['bumps', ...['headband:gold', 'cap:gold', 'wizard:gold'].slice(0, (level - 5) / 10)];
    const { view } = settleGame(st, game({ mode: '2p' }), { hour: 12, inventory });
    expect(view?.levelItems).toEqual([id]);
    expect(view?.levelGold).toBe(20 * level);
    const html = cardHtml(view!, levelSegments(view!.xpBefore, view!.xpAfter));
    expect(html).toContain(`<b class="new">${level}</b>`);
    expect(html).toContain('awline levelitem');
  });
  it('reaching level 5 adds the level-5 item one time', () => {
    const st = at(1550, 4), inventory = ['bumps'];   // BASE pays 100 xp: 1550 -> 1650 is level 5
    const { view } = settleGame(st, game({ mode: '2p' }), { hour: 12, inventory });
    expect(inventory).toContain('headband:gold'); expect(view).toMatchObject({ levelItems: ['headband:gold'] });
    const again = settleGame(st, game({ mode: '2p' }), { hour: 12, inventory });
    expect(inventory.filter(i => i === 'headband:gold')).toHaveLength(1); expect(again.view).not.toHaveProperty('levelItems');
  });
  it('a profile at level 12 gets only the level-5 item', () => {
    const inventory = ['bumps'];
    settleGame(at(12100), game({ mode: '2p' }), { hour: 12, inventory });
    expect(inventory).toEqual(['bumps', 'headband:gold']);
  });
  it('repairs a lost item: rewardLevel is already raised but the inventory lacks the milestone items', () => {
    const st = at(19600, 15), inventory = ['bumps', 'headband:gold'];   // the profile write was lost after the stats write
    const { view } = settleGame(st, game({ mode: '2p' }), { hour: 12, inventory });
    expect(inventory).toContain('cap:gold'); expect(view).toMatchObject({ levelItems: ['cap:gold'] });
    expect(view).not.toHaveProperty('levelGold'); expect(st.rewardLevel).toBe(15);   // gold is paid once, the counter stays
  });
  it('level 12 keeps its old cap without granting it to a fresh profile', () => {
    const legacy = ['bumps', 'headband:gold', 'cap:gold'], fresh = ['bumps', 'headband:gold'];
    const kept = settleGame(at(12100, 12), game({ mode: '2p' }), { hour: 12, inventory: legacy });
    const unearned = settleGame(at(12100, 12), game({ mode: '2p' }), { hour: 12, inventory: fresh });
    expect(legacy).toEqual(['bumps', 'headband:gold', 'cap:gold']);
    expect(kept.view).not.toHaveProperty('levelItems');
    expect(fresh).toEqual(['bumps', 'headband:gold']);
    expect(unearned.view).not.toHaveProperty('levelItems');
  });
  it('grants only the items up to the current level', () => {
    const inventory = ['bumps'];
    settleGame(at(1600, 5), game({ mode: '2p' }), { hour: 12, inventory });   // level 5
    expect(inventory).toContain('headband:gold'); expect(inventory).not.toContain('cap:gold');
  });
});

describe('award card line', () => {
  it('merges the level-up and its gold into one line', () => {
    const view = { name: 'Ada', xp: 100, gold: 10, xpBefore: 50, xpAfter: 150, levelGold: 40 };
    const html = cardHtml(view, levelSegments(50, 150));
    expect(html.match(/awline/g)).toHaveLength(1); expect(html).toContain('levelup'); expect(html).toContain('+40 Gold');
  });
  it('shows the level gold alone when no level boundary was crossed (retroactive pay)', () => {
    const html = cardHtml({ name: 'Ada', xp: 10, gold: 10, xpBefore: 500, xpAfter: 510, levelGold: 60 }, levelSegments(500, 510));
    expect(html).toContain('levelgold'); expect(html).not.toContain('levelup');
  });
});

describe('settleGame short matches (#1048)', () => {
  it('a short bot win neither advances nor resets the streak', () => {
    const st = newProfileStats(); st.rewardStreak = 3;
    const out = { ...game(), full: false } as Outcome;
    const { view } = settleGame(st, out, hour);
    expect(st.rewardStreak).toBe(3);
    expect(view?.streakCount).toBeUndefined();
  });
  it('a short bot loss keeps the streak', () => {
    const st = newProfileStats(); st.rewardStreak = 3;
    const out = { ...game({ winner: 1 }), full: false } as Outcome;
    settleGame(st, out, hour);
    expect(st.rewardStreak).toBe(3);
  });
});

describe('settleGame short afk and forfeit (#1048)', () => {
  it('a short afk win pays its base but leaves the streak at its count', () => {
    const st = newProfileStats(); st.rewardStreak = 3;
    const { view } = settleGame(st, { ...afk(0), full: false } as Outcome, hour);
    expect(st.rewardStreak).toBe(3);
    expect(view?.streakCount).toBeUndefined();
  });
  it('a short forfeit win does not advance, a short forfeit loss does not reset', () => {
    const w = newProfileStats(); w.rewardStreak = 3; settleGame(w, { ...forfeit(0), full: false } as Outcome, hour);
    const l = newProfileStats(); l.rewardStreak = 3; settleGame(l, { ...forfeit(1), full: false } as Outcome, hour);
    expect(w.rewardStreak).toBe(3); expect(l.rewardStreak).toBe(3);
  });
});
