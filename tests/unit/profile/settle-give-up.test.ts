import { describe, expect, it } from 'vitest';
import { settleGame, type Outcome } from '../../../src/profile/settle';
import { newProfileStats } from '../../../src/profile/model';
import type { MatchResult } from '../../../src/profile/stats';
import type { Award } from '../../../src/profile/economy';
import type { MatchStats } from '../../../src/sim/types';

const ST: MatchStats = { longest: 4, rally: 4, smashes: [4, 2], faults: [0, 1], touches: [9, 7] };
const PARTIAL: Award = { gold: 26, xp: 50, goldPoints: 21, goldSets: 5, goldGame: 0 };
const WIN: Award = { gold: 36, xp: 130, goldPoints: 21, goldSets: 5, goldGame: 10 };
const result = (o: Partial<Omit<MatchResult, 'hour'>> = {}): Omit<MatchResult, 'hour'> =>
  ({ winner: 1, score: [6, 9], points: [6, 9], sets: [1, 0], stats: ST, maxDeficit: [0, 0], playSeconds: 60, level: 1, mode: 'bot', turbo: false, setsMode: 3, ...o });
const giveUp = (o: Partial<Extract<Outcome, { kind: 'giveup' }>> = {}): Outcome => ({ kind: 'giveup', name: 'Ann', side: 0, giver: 0, result: result(), base: PARTIAL, full: true, counted: true, ...o });
const hour = { hour: 12, inventory: [] as string[] };

describe('settleGame giveup', () => {
  it('a bot give-up counts one game and one loss, pays the partial reward and breaks the reward streak', () => {
    const st = newProfileStats(); st.rewardStreak = 3;
    const { award, view } = settleGame(st, giveUp(), hour);
    expect(award).toMatchObject({ xp: 50, gold: 26 });
    expect(view).toMatchObject({ name: 'Ann', xp: 50, gold: 26, xpBefore: 0, xpAfter: 50 });
    expect(view?.streakCount).toBeUndefined();
    expect(st).toMatchObject({ games: 1, wins: 0, losses: 1, rewardStreak: 0, xp: 50 });
  });
  it('a give-up wins nothing: no first win, no feat counters, no zero-point secret', () => {
    const st = newProfileStats();
    settleGame(st, giveUp({ result: result({ score: [0, 3], setsMode: 1, sets: [0, 0] }) }), hour);
    expect(st.firstWinGold).toBeFalsy();
    expect(st.secret?.zero).toBeUndefined();
    expect(st.shutouts).toBe(0);
  });
  it('leaves no outcome receipt and keeps the career step', () => {
    const st = newProfileStats(); st.careerStep = 1;
    settleGame(st, giveUp(), { ...hour, career: 'c2', careerName: 'X' });
    expect(st.careerStep).toBe(1);
    expect(st.afkReceipts ?? []).toEqual([]);
  });
  it('two players on one device count no statistics, wins or streak, but pay the partial reward without a winner', () => {
    const st = newProfileStats(); st.rewardStreak = 2;
    const { award } = settleGame(st, giveUp({ giver: null, counted: false, result: result({ mode: '2p', winner: 0 }) }), hour);
    expect(award).toMatchObject({ xp: 50, gold: 26 });
    expect(st).toMatchObject({ games: 0, wins: 0, losses: 0, rewardStreak: 2 });
  });
  it('the tournament stayer is paid the reward for the points played and no statistics change', () => {
    const st = newProfileStats();
    const { award } = settleGame(st, giveUp({ giver: 1, counted: false, base: PARTIAL, result: result({ mode: 'tournament', winner: 0 }) }), hour);
    expect(award).toMatchObject({ xp: 50, gold: 26 });
    expect(st).toMatchObject({ games: 0, wins: 0, losses: 0 });
  });
  it('an unpaid bot match counts nothing', () => {
    const st = newProfileStats();
    const { award } = settleGame(st, giveUp(), { ...hour, unpaid: true });
    expect(award).toBeNull();
    expect(st.games).toBe(0);
  });
});

describe('settleGame: who a toast names', () => {
  const first = (o: Outcome) => settleGame(newProfileStats(), o, hour).unlocks.map(u => JSON.stringify(u));
  const game = (mode: 'tournament' | '2p' | 'bot'): Outcome => ({ kind: 'game', name: 'Ann', side: 0, result: result({ winner: 0, mode }), base: WIN, full: true });
  it('a normally finished tournament game names no profile, as before #2410; a 2p game does', () => {
    const tour = first(game('tournament')), twoP = first(game('2p'));
    expect(twoP.length).toBeGreaterThan(0);
    expect(tour.some(x => String(x).includes('Ann'))).toBe(false);
    expect(twoP.some(x => String(x).includes('Ann'))).toBe(true);
  });
});
