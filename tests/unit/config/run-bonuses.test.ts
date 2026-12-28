import { describe, expect, it } from 'vitest';
import { BALL_R0, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, GROUND, NET_TOP, NET_W, NET_X } from '../../../src/config/constants';
import { RUN_BONUSES, RUN_BONUS_IDS, isRunRules, runBotLevel, runPicksAllowed, runRival } from '../../../src/config/run-bonuses';

const times = (id: string, n: number): string[] => Array<string>(n).fill(id);
/** Every combination of levels of body, net and ball. */
const shapes = [0, 1, 2, 3].flatMap(body => [0, 1, 2].flatMap(net => [0, 1, 2].map(ball => ({ body, net, ball }))));
const value = (id: 'body' | 'net' | 'ball', level: number): number => (level ? RUN_BONUSES[id].levels[level - 1]! : 1);

describe('#2976 bonuses of a run', () => {
  it('has 14 bonuses with 30 levels: 8 for the player, 2 against the rival, 4 for both', () => {
    expect(RUN_BONUS_IDS).toHaveLength(14);
    expect(RUN_BONUS_IDS.reduce((n, id) => n + RUN_BONUSES[id].levels.length, 0)).toBe(30);
    expect(['you', 'rival', 'both'].map(g => RUN_BONUS_IDS.filter(id => RUN_BONUSES[id].group === g).length)).toEqual([8, 2, 4]);
  });
  it('allows a set of body, net and ball exactly when the ball has room over the net and the body does not cover the court', () => {
    for (const { body, net, ball } of shapes) {
      const free = Math.round((GROUND - NET_TOP) * value('net', net)) - (BLOB_UP_Y + BLOB_R_UP) * value('body', body);
      const reach = 2 * (BLOB_R_LOW * value('body', body) + BALL_R0 * value('ball', ball)) / (NET_X - NET_W / 2);
      expect(runPicksAllowed([...times('body', body), ...times('net', net), ...times('ball', ball)]), JSON.stringify({ body, net, ball, free, reach }))
        .toBe(free >= 30 && reach <= 0.4);
    }
  });
  it('allows every bonus up to its highest level, and no further', () => {
    for (const id of RUN_BONUS_IDS) {
      const max = RUN_BONUSES[id].levels.length;
      expect(runPicksAllowed(times(id, max)), id).toBe(true);
      expect(runPicksAllowed(times(id, max + 1)), id).toBe(false);
    }
    expect(runPicksAllowed(['toString'])).toBe(false);
  });
  it.each([null, 7, {}, { v: 1, step: 1 }, { v: 1, step: 1.5, picks: [] }, { v: 1, step: 1000, picks: [] }, { v: 1, step: 3, picks: [4] }, { v: 1, step: 1, picks: ['feet'] }])('refuses %j as run rules', bad => {
    expect(isRunRules(bad)).toBe(false);
  });
  it('accepts step 1 without a pick and step 999', () => {
    expect([isRunRules({ v: 1, step: 1, picks: [] }), isRunRules({ v: 1, step: 999, picks: ['feet'] })]).toEqual([true, true]);
  });
});

it('#2976 every rival number gets harder or stays from step to step, and the level goes up twice', () => {
  for (let step = 2; step <= 20; step++) {
    const a = runRival(step - 1), b = runRival(step);
    expect([b.react <= a.react, b.err <= a.err, b.jumpP >= a.jumpP, b.speed >= a.speed], `step ${step}`).toEqual([true, true, true, true]);
  }
  expect([1, 3, 4, 6, 7, 10, 50].map(runBotLevel)).toEqual([0, 0, 1, 1, 2, 2, 2]);
});
