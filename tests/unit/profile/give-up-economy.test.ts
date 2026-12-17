import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { awardFor, giveUpBase, giveUpWinnerBase, type EarlyEnd } from '../../../src/profile/economy';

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
  it('pays nothing when no point was played', () => {
    const none: EarlyEnd = { sets: [0, 0], setScores: [], score: [0, 0], smashes: [0, 0] };
    expect(giveUpBase(none, 0, rules(), 'bot', 1, none.score)).toMatchObject({ xp: 0, gold: 0 });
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

describe('giveUpWinnerBase', () => {
  it('pays the tournament winner the normal win reward for the points played', () => {
    expect(giveUpWinnerBase(mid, 0, rules('tournament'), 'tournament', 0, mid.score)).toMatchObject({ xp: 130, gold: 36 });
  });
  it('pays nothing when no point was played', () => {
    const none: EarlyEnd = { sets: [0, 0], setScores: [], score: [0, 0], smashes: [0, 0] };
    expect(giveUpWinnerBase(none, 1, rules('tournament'), 'tournament', 0, none.score)).toMatchObject({ xp: 0, gold: 0 });
  });
});
