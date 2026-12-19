import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { awardFor, departureBase, giveUpBase, type EarlyEnd } from '../../../src/profile/economy';

const rules = (mode: RuleInputs['mode'] = 'bot', setsMode: RuleInputs['setsMode'] = 3): RuleInputs => ({ mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode });
/** Best of 3 to 15: set 1 finished 15:11, set 2 open at 6:9, smashes 4:2. */
const mid: EarlyEnd = { sets: [1, 0], setScores: [[15, 11]], score: [6, 9], smashes: [4, 2] };

describe('giveUpBase', () => {
  it('pays the points, won sets and smashes played, with no flat game amount and no win extras', () => {
    expect(giveUpBase(mid, 0, rules(), 'bot', 1, mid.score)).toMatchObject({ xp: 50, gold: 26 });
    expect(giveUpBase(mid, 1, rules(), 'bot', 1, mid.score)).toMatchObject({ xp: 44, gold: 20 });
  });
  it('pays less than the same points lost at the end (the flat game XP is missing)', () => {
    const finished = awardFor({ winner: 1, side: 0, sets: [1, 1], setScores: [[15, 11], [6, 15]], smashes: [4, 2], mode: 'bot', target: 15, pointsToWin: 15, botLevel: 1 });
    expect(finished).toMatchObject({ xp: 90, gold: 26 });
    expect(giveUpBase(mid, 0, rules(), 'bot', 1, mid.score).xp).toBe(50);
  });
  it('scales the bot reward by the bot factor and nothing else by a factor', () => {
    expect(giveUpBase(mid, 0, rules(), 'bot', 2, mid.score)).toMatchObject({ xp: 75, gold: 39 });
    expect(giveUpBase(mid, 0, rules('tournament'), 'tournament', 2, mid.score)).toMatchObject({ xp: 50, gold: 26 });
  });
  it('reads the open set from openScore: 0-0 during a set break, where score is already the last finished set', () => {
    const brk: EarlyEnd = { sets: [1, 0], setScores: [[15, 11]], score: [15, 11], smashes: [0, 0] };
    expect(giveUpBase(brk, 0, rules(), 'bot', 1, [0, 0])).toMatchObject({ xp: 30, gold: 20 });
  });
  it('never pays more than the points target of gold per set', () => {
    const over: EarlyEnd = { sets: [0, 0], setScores: [], score: [19, 3], smashes: [0, 0] };
    expect(giveUpBase(over, 0, rules(), 'bot', 1, over.score).gold).toBe(15);
  });
});

describe('departureBase', () => {
  const online = rules('online');
  it('pays the staying winner the match so far as a played game, as before', () => {
    expect(departureBase(mid, 0, 0, online, mid.score)).toEqual(awardFor({ winner: 0, side: 0, sets: [1, 0], setScores: [[15, 11], [6, 9]], smashes: [4, 2], mode: 'online', target: 15, pointsToWin: 15, botLevel: 0 }));
  });
  it('pays the leaving seat what it played by the give-up rule, never as a game', () => {
    expect(departureBase(mid, 0, 1, online, mid.score)).toEqual(giveUpBase(mid, 1, online, 'online', 0, mid.score));
    expect(departureBase(mid, 0, 1, online, mid.score)).toMatchObject({ xp: 44, gold: 20, goldGame: 0 });
  });
  it('reads the open set as 0-0 for the leaver during a set break', () => {
    const brk: EarlyEnd = { sets: [1, 0], setScores: [[15, 11]], score: [15, 11], smashes: [0, 0] };
    expect(departureBase(brk, 0, 1, online, [0, 0])).toMatchObject({ xp: 22, gold: 11 });
  });
  it('pays a scoreless leaver nothing, also with a smash on record', () => {
    const none: EarlyEnd = { sets: [0, 0], setScores: [], score: [0, 0], smashes: [0, 1] };
    expect(departureBase(none, 0, 1, online, none.score)).toEqual({ gold: 0, xp: 0 });
  });
  it('never pays the leaver more than the same points pay in a match played to the end', () => {
    const scored: EarlyEnd[] = [mid, { sets: [0, 0], setScores: [], score: [19, 3], smashes: [1, 1] }, { sets: [1, 1], setScores: [[15, 11], [9, 15]], score: [0, 0], smashes: [3, 3] }];
    for (const e of scored) for (const side of [0, 1] as const) {
      const full = awardFor({ winner: 1, side, sets: [e.sets[0], e.sets[1]], setScores: [...e.setScores, e.score], smashes: [e.smashes[0], e.smashes[1]], mode: 'online', target: 15, pointsToWin: 15, botLevel: 0 });
      const part = departureBase(e, side === 0 ? 1 : 0, side, online, e.score);
      expect(part.gold).toBeLessThanOrEqual(full.gold);
      expect(part.xp).toBeLessThanOrEqual(full.xp);
    }
  });
});
