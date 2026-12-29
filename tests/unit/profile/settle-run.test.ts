import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { RunRules } from '../../../src/config/run-bonuses';
import { ACH_TIERS, achReported, achTierGold } from '../../../src/data/achievement-tiers';
import { settleVerified, type VerifiedFacts } from '../../../src/profile/canonical-match';
import { newProfileStats } from '../../../src/profile/model';
import { recordRunBest } from '../../../src/profile/stats';
import type { ProfileStats } from '../../../src/config/types';
import type { ReplayRules } from '../../../src/sim/replay';

// Which records a match of a Bonus Run moves (#3099): a whole run is one match and, from its third win on, one win.
const rulesOf = (run: RunRules): ReplayRules => ({ mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: run.step <= 3 ? 0 : run.step <= 6 ? 1 : 2, run });
const facts = (own: number, rival: number, over: Partial<VerifiedFacts> = {}): VerifiedFacts => ({
  winner: own > rival ? 0 : 1, score: [own, rival], sets: own > rival ? [1, 0] : [0, 1], setScores: [[own, rival]], smashes: [6, 1], longest: 60, deficits: [0, 0], faults: [0, 0], playSeconds: 70, ...over,
});
const play = (st: ProfileStats, step: number, v: VerifiedFacts, picks: string[] = [], hour = 12) => settleVerified(st, v, rulesOf({ v: 1, step, picks }), 0, { hour, inventory: [], firstWinGold: true });

describe('a match of a Bonus Run in the records (#3099)', () => {
  it('counts a run of five matches as one match and one win', () => {
    const st = newProfileStats(), seen: number[][] = [];
    for (const step of [1, 2, 3, 4]) { play(st, step, facts(5, 2)); seen.push([st.games, st.wins, st.losses]); }
    play(st, 5, facts(1, 5)); seen.push([st.games, st.wins, st.losses]);
    expect(seen).toEqual([[1, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 0], [1, 1, 0]]);
  });

  it.each([1, 2, 3])('counts a run lost in match %i as one match and one loss', last => {
    const st = newProfileStats();
    for (let step = 1; step < last; step++) play(st, step, facts(5, 2));
    play(st, last, facts(3, 5));
    expect([st.games, st.wins, st.losses]).toEqual([1, 0, 1]);
  });

  it('adds up points, smashes, faults and play time of every match, and keeps the best smashes of one match', () => {
    const st = newProfileStats();
    play(st, 1, facts(5, 2, { smashes: [3, 0], faults: [1, 0] })); play(st, 2, facts(5, 4, { smashes: [6, 0] })); play(st, 3, facts(1, 5, { smashes: [2, 0] }));
    expect(st).toMatchObject({ points: 11, pointsAgainst: 11, smashes: 11, maxSmashGame: 6, faults: 1, seconds: 210 });
  });

  it('leaves out the points either side had at the start', () => {
    const st = newProfileStats();
    play(st, 3, facts(5, 4), ['start', 'start']);
    expect([st.points, st.pointsAgainst]).toEqual([3, 4]);
    play(st, 13, facts(5, 4), ['start']);   // the rival of match 13 starts with 2
    expect([st.points, st.pointsAgainst]).toEqual([7, 6]);
  });

  it('moves neither a streak nor an achievement a bonus makes too easy', () => {
    const st = newProfileStats();
    st.streak = 2; st.bestStreak = 4; st.rewardStreak = 3;
    play(st, 3, facts(5, 0)); play(st, 7, facts(5, 0)); play(st, 8, facts(0, 5));
    expect(st).toMatchObject({ streak: 2, bestStreak: 4, rewardStreak: 3, longestRally: 0, shutouts: 0, cleanWins: 0, comebacks: 0, botWins: [0, 0, 0] });
  });

  it('moves no achievement marked `notInRun`', () => {
    const st = newProfileStats(), marked = ACH_TIERS.filter(a => a.notInRun);
    expect(marked.length).toBeGreaterThan(0);
    for (const step of [1, 2, 3, 7]) play(st, step, facts(5, 0));
    for (const a of marked) expect(a.val(st), a.id).toBe(0);
  });

  it('counts every won match for the run counter, a night match and a match lost without a point', () => {
    const st = newProfileStats();
    play(st, 4, facts(5, 1)); play(st, 5, facts(5, 1)); play(st, 6, facts(0, 5), [], 3);
    expect(st.secret).toMatchObject({ runwins: 2, owl: 1, zero: 1 });
  });

  it('counts a given-up match like a lost one, without the feats of a played match', () => {
    const st = newProfileStats();
    play(st, 1, facts(0, 3, { ending: 'giveup', giver: 0, sets: [0, 0], setScores: [] }));
    expect(st).toMatchObject({ games: 1, wins: 0, losses: 1, points: 0, pointsAgainst: 3, seconds: 70 });
    expect(st.secret.zero ?? 0).toBe(0);
  });

  it('pays what it paid before: own points and smashes, no first-win gold', () => {
    const st = newProfileStats(), s = play(st, 4, facts(5, 1), ['start'])!;
    expect(s.award).toMatchObject({ goldPoints: 4, goldSets: 0, goldGame: 0 });
    expect(s.view?.firstWinGold).toBeUndefined(); expect(st.firstWinGold).not.toBe(true);
  });
});

describe('the achievement for won run matches (#3101)', () => {
  const ach = ACH_TIERS.find(a => a.id === 'runwins');
  const value = (st: ReturnType<typeof newProfileStats>) => ach?.val(st);
  it('has the levels 1, 10 and 100, paid 20, 50 and 100 gold, and the server counts it', () => {
    expect(ach?.thresholds).toEqual([1, 10, 100]);
    expect([1, 2, 3].map(tier => achTierGold(ach!, tier))).toEqual([20, 50, 100]);
    expect(achReported('runwins')).toBe(false);
  });
  it('counts each won match over all runs, and no lost or given-up one', () => {
    const st = newProfileStats();
    for (const step of [1, 2, 3, 4]) play(st, step, facts(5, 1));
    play(st, 5, facts(1, 5)); play(st, 1, facts(5, 1)); play(st, 2, facts(3, 0, { ending: 'giveup', giver: 0, sets: [0, 0], setScores: [] }));
    expect(value(st)).toBe(5);
  });
  it.each(['settled first', 'best run noted first'])('starts at the best run of before, and every new win adds to it (%s)', order => {
    const st = newProfileStats(); st.runBest = 6;
    expect(value(st)).toBe(6);
    for (const step of [1, 2, 3, 4, 5, 6, 7]) {
      if (order === 'settled first') { play(st, step, facts(5, 1)); recordRunBest(st, step); } else { recordRunBest(st, step); play(st, step, facts(5, 1)); }
      expect(value(st)).toBe(6 + step);
    }
    expect(st.runBest).toBe(7);
  });
  it('shows the best run when a merge of two devices kept a smaller count, and still adds a win to that count', () => {
    const st = newProfileStats(); st.runBest = 6; st.secret = { ...st.secret, runwins: 1 };
    expect(value(st)).toBe(6);
    play(st, 1, facts(5, 1));
    expect([st.secret.runwins, value(st)]).toEqual([2, 6]);
    st.secret.runwins = 9;
    expect(value(st)).toBe(9);
  });
  it.each(['settled first', 'best run noted first'])('counts the first win of a new player once (%s)', order => {
    const st = newProfileStats();
    if (order === 'settled first') { play(st, 1, facts(5, 1)); recordRunBest(st, 1); } else { recordRunBest(st, 1); play(st, 1, facts(5, 1)); }
    expect(value(st)).toBe(1);
  });
});
