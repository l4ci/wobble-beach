import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { settleVerified, type VerifiedFacts } from '../../../src/profile/canonical-match';
import { levelFor, levelRewards } from '../../../src/profile/economy';
import { newProfileStats } from '../../../src/profile/model';
import type { ReplayRules } from '../../../src/sim/replay';

// The server's settlement of a verified ticket result (#1343) pays what the client pays for the same end. The numbers mirror
// the client's own AFK settlement cases (tests/unit/app/match-settlement.test.ts): same rules, score and smashes.
const online: ReplayRules = { mode: 'online', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: false } };
const lg = (xp: number) => levelRewards(1, levelFor(xp)).gold;
const facts = (over: Partial<VerifiedFacts>): VerifiedFacts =>
  ({ winner: 0, score: [0, 0], sets: [0, 0], setScores: [], smashes: [2, 1], playSeconds: 61, ...over });
const ctx = { hour: 12, inventory: [] as string[] };

describe('settleVerified: a server-verified result settled with the client rules', () => {
  it.each(['bot', '2p', 'tournament', 'online'] as const)('%s doubles both sides of full and short matches, including the streak', mode => {
    for (const short of [false, true]) for (const side of [0, 1] as const) {
      const rules: ReplayRules = { ...online, mode, level: 2, custom: { ...CUSTOM_DEFAULT, on: short, points: 7 } };
      const result = facts({ score: [15, 3], sets: [1, 0], setScores: [[15, 3]] });
      const weekday = { ...newProfileStats(), rewardStreak: 2 }, weekend = { ...weekday };
      const ordinary = settleVerified(weekday, result, rules, side, ctx)!;
      const doubled = settleVerified(weekend, result, rules, side, { ...ctx, weekendFactor: 2 })!;
      expect(doubled.award?.xp).toBe(ordinary.award!.xp * 2);
      expect(doubled.award?.gold).toBe(ordinary.award!.gold * 2);
      expect(doubled.view).toMatchObject({ weekendExtraXp: ordinary.award!.xp, weekendExtraGold: ordinary.award!.gold });
      expect(weekend.rewardStreak).toBe(weekday.rewardStreak);
    }
  });

  it.each(['afk', 'departure'] as const)('%s doubles only the payable match amounts', ending => {
    for (const side of [0, 1] as const) {
      const result = facts({ ending, score: [8, 3] });
      const weekday = settleVerified(newProfileStats(), result, online, side, ctx)!;
      const weekend = settleVerified(newProfileStats(), result, online, side, { ...ctx, weekendFactor: 2 })!;
      expect(weekend.award?.xp).toBe(weekday.award!.xp * 2);
      expect(weekend.award?.gold).toBe(weekday.award!.gold * 2);
    }
  });

  it('an AFK end pays the AFK award (20-gold floor at 8-3), not the finished-match award', () => {
    const st = newProfileStats();
    const s = settleVerified(st, facts({ ending: 'afk', score: [8, 3] }), online, 0, ctx);
    expect(s?.award).toMatchObject({ xp: 100, gold: 20 });
    expect(st).toMatchObject({ xp: 100, gold: 20 + lg(100), rewardStreak: 1 });
  });

  it('a departure win pays the score so far as a played game, with the streak on top', () => {
    const st = { ...newProfileStats(), rewardStreak: 2 };
    settleVerified(st, facts({ ending: 'departure', score: [1, 3] }), online, 0, ctx);
    expect(st).toMatchObject({ xp: 112, gold: 54, rewardStreak: 3 });
  });

  it('a departure read during a set break does not count the finished set twice', () => {
    const st = newProfileStats();
    const s = settleVerified(st, facts({ ending: 'departure', score: [15, 8], sets: [1, 0], setScores: [[15, 8]] }), online, 0, ctx);
    expect(s?.view).toMatchObject({ goldPoints: 15, goldSets: 5, goldGame: 10 });
    expect(st).toMatchObject({ xp: 114, gold: 70 });
  });

  it.each(['bot', '2p', 'tournament', 'online'] as const)('%s: a finished match of several sets counts the points of all sets (#2789)', mode => {
    const result = facts({ score: [15, 13], sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]] });
    for (const side of [0, 1] as const) {
      const st = newProfileStats();
      settleVerified(st, result, { ...online, mode, level: 1 }, side, ctx);
      expect([st.points, st.pointsAgainst]).toEqual(side === 0 ? [39, 40] : [40, 39]);
    }
  });

  it.each(['afk', 'departure', 'giveup'] as const)('%s counts each set once, in an open set and at a set break (#2789)', ending => {
    const rules: ReplayRules = ending === 'giveup' ? { ...online, mode: 'bot', level: 1 } : online;
    const points = (score: [number, number]) => {
      const st = newProfileStats();
      settleVerified(st, facts({ ending, giver: 0, winner: 1, score, sets: [1, 0], setScores: [[15, 8]] }), rules, 0, ctx);
      return [st.points, st.pointsAgainst];
    };
    expect(points([4, 2])).toEqual([19, 10]);
    expect(points([15, 8])).toEqual([15, 8]);
  });

  // #2869. XP: 2 a point, 2 a smash (2 and 1), 40 for the game, 40 for the win. Gold: finished sets only, at least 20 for the winner.
  const timed: ReplayRules = { ...online, custom: { ...CUSTOM_DEFAULT, on: true, sets: 3, time: 60 } };
  it.each([
    { at: 'the break after set 1', rules: online, end: { score: [15, 8], sets: [1, 0], setScores: [[15, 8]] }, pay: [[20, 114], [8, 58]] },
    { at: 'the break after set 2', rules: online, end: { score: [9, 15], sets: [1, 1], setScores: [[15, 8], [9, 15]] }, pay: [[29, 132], [28, 88]] },
    { at: 'the start of set 2', rules: online, end: { score: [0, 0], sets: [1, 0], setScores: [[15, 8]] }, pay: [[20, 114], [8, 58]] },
    { at: 'open set 1', rules: online, end: { score: [8, 3], sets: [0, 0], setScores: [] }, pay: [[20, 100], [0, 48]] },
    { at: 'open set 2', rules: online, end: { score: [4, 2], sets: [1, 0], setScores: [[15, 8]] }, pay: [[20, 122], [8, 62]] },
    { at: 'a time-limit set break', rules: timed, end: { score: [12, 8], sets: [1, 0], setScores: [[12, 8]] }, pay: [[20, 92], [8, 50]] },
    { at: 'a time-limit open set above the finished one', rules: timed, end: { score: [12, 8], sets: [1, 0], setScores: [[6, 3]] }, pay: [[20, 104], [3, 56]] },
  ] as const)('2869 an AFK end at $at pays each finished set and each point once', ({ rules, end, pay }) => {
    const awards = ([0, 1] as const).map(side => settleVerified(newProfileStats(), facts({ ending: 'afk', ...end } as Partial<VerifiedFacts>), rules, side, ctx)!.award!);
    expect(awards.map(a => [a.gold, a.xp])).toEqual(pay);
  });

  it('the leaver of a departure earns the points played, not a game, and its reward streak breaks', () => {
    const st = { ...newProfileStats(), rewardStreak: 4 };
    const s = settleVerified(st, facts({ ending: 'departure', score: [1, 3] }), online, 1, ctx);
    expect(s?.award).toMatchObject({ gold: 3, xp: 8 });
    expect(st).toMatchObject({ xp: 8, gold: 3, rewardStreak: 0 });
  });

  it('a scoreless departure pays the leaver nothing', () => {
    const st = { ...newProfileStats(), rewardStreak: 4 };
    const s = settleVerified(st, facts({ ending: 'departure', score: [0, 0] }), online, 1, ctx);
    expect(s?.award).toMatchObject({ gold: 0, xp: 0 });
    expect(st).toMatchObject({ gold: 0, xp: 0, rewardStreak: 0 });
  });

  it('a local two-player side that never sent input earns nothing; bot vs bot settles nothing', () => {
    const local: ReplayRules = { mode: '2p', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: false } };
    const result = facts({ score: [15, 3], sets: [1, 0], setScores: [[15, 3]] });
    const idle = newProfileStats(), played = newProfileStats();
    expect(settleVerified(idle, result, local, 0, { ...ctx, idle: [true, false], weekendFactor: 2 })?.award).toMatchObject({ gold: 0, xp: 0 });
    expect(settleVerified(played, result, local, 0, ctx)?.award?.gold).toBeGreaterThan(0);
    expect(settleVerified(newProfileStats(), result, { ...local, mode: 'bots' }, 0, { ...ctx, weekendFactor: 2 })).toBeNull();
  });
});

// #1724 T3: rewards, quests and statistics follow the level and the result only; the bot's personality changes none of them.
describe('settleVerified: a personality match pays what a Classic match pays', () => {
  it.each([0, 1, 2])('level %i, won and lost, full and AFK', level => {
    const bot: ReplayRules = { mode: 'bot', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: false }, level };
    const ends = [
      facts({ winner: 0, score: [15, 9], sets: [1, 0], setScores: [[15, 9]] }),
      facts({ winner: 1, score: [6, 15], sets: [0, 1], setScores: [[6, 15]] }),
      facts({ ending: 'afk', score: [8, 3] }),
    ];
    for (const end of ends) {
      const classicStats = { ...newProfileStats(), rewardStreak: 1 }, smasherStats = { ...newProfileStats(), rewardStreak: 1 };
      const classic = settleVerified(classicStats, end, { ...bot, personality: ['classic', 'classic'] }, 0, ctx);
      const smasher = settleVerified(smasherStats, end, { ...bot, personality: ['classic', 'smasher'] }, 0, ctx);
      expect(smasher).toEqual(classic);
      expect(smasherStats).toEqual(classicStats);
      expect(classic?.award?.xp).toBeGreaterThan(0);
    }
  });
});
