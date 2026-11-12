import { describe, expect, it } from 'vitest';
import { settleGame, type Outcome } from '../../../src/profile/settle';
import { newProfileStats } from '../../../src/profile/model';
import { hasAfkReceipt } from '../../../src/profile/stats';
import type { MatchResult } from '../../../src/profile/stats';
import type { Award } from '../../../src/profile/economy';
import type { MatchStats } from '../../../src/sim/types';

const ST: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
const BASE: Award = { gold: 100, xp: 100, goldPoints: 60, goldSets: 30, goldGame: 10 };
const result = (o: Partial<Omit<MatchResult, 'hour'>> = {}): Omit<MatchResult, 'hour'> =>
  ({ winner: 0, score: [15, 10], sets: [1, 0], stats: ST, maxDeficit: [0, 0], playSeconds: 60, level: 2, mode: 'bot', turbo: false, setsMode: 1, ...o });
const game = (o: Partial<Omit<MatchResult, 'hour'>> = {}, side: 0 | 1 = 0): Outcome => ({ kind: 'game', name: 'Ann', side, result: result(o), base: BASE });
const afk = (winner: 0 | 1, side: 0 | 1 = 0): Outcome => ({ kind: 'afk', name: 'Ann', side, winner, points: [8, 3], stats: ST, playSeconds: 30, base: BASE, receiptId: 'r1' });
const forfeit = (winner: 0 | 1, side: 0 | 1 = 0): Outcome => ({ kind: 'forfeit', name: 'Ann', side, winner });
const hour = { hour: 12, inventory: [] as string[] };

describe('settleGame game', () => {
  it('a bot win pays base times the streak boost, scales the card by the bot factor and moves the streak', () => {
    const st = newProfileStats(); st.rewardStreak = 1;
    const { award, view, unlocks } = settleGame(st, game(), hour);
    expect(award).toMatchObject({ xp: 120, gold: 120 });   // 2nd win pays 1.2x
    expect(st).toMatchObject({ games: 1, wins: 1, xp: award!.xp, gold: award!.gold + 40, rewardStreak: 2 });   // + level 2 gold: 120 xp reaches level 2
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
  it('rewardLevel above the current level pays nothing and does not go down', () => {
    const st = lvl(0); st.rewardLevel = 9;
    const { view } = settleGame(st, game({ mode: '2p' }), hour);
    expect(view).not.toHaveProperty('levelGold'); expect(st.rewardLevel).toBe(9);
  });
});

describe('settleGame milestone items', () => {
  const at = (xp: number, rewardLevel?: number) => { const st = newProfileStats(); st.xp = xp; if (rewardLevel) st.rewardLevel = rewardLevel; return st; };
  it('reaching level 5 adds the level-5 item one time', () => {
    const st = at(1550, 4), inventory = ['bumps'];   // BASE pays 100 xp: 1550 -> 1650 is level 5
    const { view } = settleGame(st, game({ mode: '2p' }), { hour: 12, inventory });
    expect(inventory).toContain('headband:gold'); expect(view).toMatchObject({ levelItems: ['headband:gold'] });
    const again = settleGame(st, game({ mode: '2p' }), { hour: 12, inventory });
    expect(inventory.filter(i => i === 'headband:gold')).toHaveLength(1); expect(again.view).not.toHaveProperty('levelItems');
  });
  it('a profile at level 12 gets the level-5 and level-10 items', () => {
    const inventory = ['bumps'];
    settleGame(at(12100), game({ mode: '2p' }), { hour: 12, inventory });
    expect(inventory).toEqual(expect.arrayContaining(['headband:gold', 'cap:gold'])); expect(inventory).not.toContain('wizard:gold');
  });
});
