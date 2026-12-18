import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { settleVerified, type VerifiedFacts } from '../../../src/profile/canonical-match';
import { newProfileStats } from '../../../src/profile/model';
import type { ReplayRules } from '../../../src/sim/replay';

// The server's settlement of a verified give-up (#2410) pays what the client pays at the same state (give-up-economy.test.ts):
// best of 3 to 15, set 1 finished 15:11, open set 6:9, smashes 4:2, bot level 1.
const rules = (mode: ReplayRules['mode'], level = 1): ReplayRules => ({ mode, turbo: false, setsMode: 3, level, custom: { ...CUSTOM_DEFAULT, on: false } });
const mid = (giver: 0 | 1 | null, over: Partial<VerifiedFacts> = {}): VerifiedFacts =>
  ({ ending: 'giveup', giver, winner: giver === 1 ? 0 : 1, score: [6, 9], sets: [1, 0], setScores: [[15, 11]], smashes: [4, 2], playSeconds: 90, ...over });
const ctx = { hour: 12, inventory: [] as string[] };

describe('settleVerified: a give-up', () => {
  it('pays the giver of a bot match the points, sets and smashes played, and counts a lost game', () => {
    for (const [side, xp, gold] of [[0, 50, 26], [1, 44, 20]] as const) {
      const st = newProfileStats();
      const s = settleVerified(st, mid(0), rules('bot'), side, ctx)!;
      expect(s.award).toMatchObject({ xp, gold });
      expect(s.view).toMatchObject({ goldGame: 0 });
    }
    const st = { ...newProfileStats(), rewardStreak: 2 };
    settleVerified(st, mid(0), rules('bot'), 0, ctx);
    expect(st).toMatchObject({ games: 1, losses: 1, wins: 0 });
    expect(st.rewardStreak ?? 0).toBe(0);
  });
  it('multiplies a bot give-up by the bot factor', () => {
    expect(settleVerified(newProfileStats(), mid(0), rules('bot', 2), 0, ctx)!.award).toMatchObject({ xp: 75, gold: 39 });
  });
  it('pays the staying side of a tournament the normal win reward, the giver the partial reward, and counts no statistics', () => {
    const winner = newProfileStats(), giver = newProfileStats();
    expect(settleVerified(winner, mid(1), rules('tournament', 0), 0, ctx)!.award).toMatchObject({ xp: 130, gold: 36 });
    expect(settleVerified(giver, mid(1), rules('tournament', 0), 1, ctx)!.award).toMatchObject({ xp: 44, gold: 20 });
    expect(winner).toMatchObject({ games: 0, wins: 0 });
    expect(giver).toMatchObject({ games: 0, losses: 0 });
  });
  it('pays both sides of two players on one device the partial reward, never an idle side', () => {
    expect(settleVerified(newProfileStats(), mid(null), rules('2p'), 0, ctx)!.award).toMatchObject({ xp: 50, gold: 26 });
    expect(settleVerified(newProfileStats(), mid(null), rules('2p'), 1, { ...ctx, idle: [false, true] })!.award).toMatchObject({ xp: 0, gold: 0 });
  });
  it('pays nothing when no point was played, for any seat', () => {
    const none = mid(0, { score: [0, 0], sets: [0, 0], setScores: [], smashes: [0, 0] });
    for (const mode of ['bot', 'tournament', '2p'] as const) for (const side of [0, 1] as const) {
      expect(settleVerified(newProfileStats(), { ...none, giver: mode === '2p' ? null : 0 }, rules(mode), side, ctx)!.award).toMatchObject({ xp: 0, gold: 0 });
    }
  });
  it('reads the running set as 0-0 during a set break', () => {
    const brk = mid(0, { score: [15, 11], sets: [1, 0], setScores: [[15, 11]], smashes: [0, 0] });
    expect(settleVerified(newProfileStats(), brk, rules('bot'), 0, ctx)!.award).toMatchObject({ xp: 30, gold: 20 });
  });
  it('adds the weekend factor on top, as for any award', () => {
    expect(settleVerified(newProfileStats(), mid(0), rules('bot'), 0, { ...ctx, weekendFactor: 2 })!.award).toMatchObject({ xp: 100, gold: 52 });
  });
});
