import { describe, expect, it } from 'vitest';
import { BALL_R0, BLOB_SPEED, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, GROUND, NET_TOP, NET_W, NET_X } from '../../../src/config/constants';
import { RUN_BONUSES, RUN_BONUS_IDS, isRunRules, RUN_MAX_STEP, RUN_POINTS, runBotLevel, runConfig, sameRun, runPicksAllowed, runRival, runRivalStart, runVersion } from '../../../src/config/run-bonuses';
import { FULL_SETS } from '../sim/support/strength-run';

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
  it.each([null, 7, {}, { v: 1, step: 1 }, { v: 1, step: 1.5, picks: [] }, { v: 1, step: 1000, picks: [] }, { v: 1, step: 3, picks: [4] }, { v: 1, step: 1, picks: ['feet'] }, { v: 2, step: 18, picks: [] }, { v: 3, step: 19, picks: [] }])('refuses %j as run rules', bad => {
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

describe('#3094 the rivals after match 18', () => {
  const at = (step: number, picks: string[] = [], v = runVersion(step)) => runConfig({ v, step, picks });
  it('get stronger with every match up to the last one: more speed, better aim, a bigger body, sooner back on the ground', () => {
    for (let step = 19; step <= RUN_MAX_STEP; step++) {
      const a = at(step - 1), b = at(step);
      expect([b.rival!.speed > a.rival!.speed, b.rival!.err < a.rival!.err, b.size[1] > a.size[1], b.float[1] > a.float[1]], `match ${step}`).toEqual([true, true, true, true]);
      expect(b.rival!.err).toBeGreaterThan(0);
    }
  });
  it('move less than 8 px per tick, the width of the zone in which a bot stands still: a longer step jumps over it and trembles', () => {
    for (let step = 1; step <= RUN_MAX_STEP; step++) {
      const c = at(step);
      expect(BLOB_SPEED * c.rival!.speed * c.speed[1], `match ${step}`).toBeLessThan(8);
    }
    for (let level = 0; level <= RUN_BONUSES.boots.levels.length; level++) expect(at(RUN_MAX_STEP, times('boots', level)).speed[1]).toBeLessThanOrEqual(1);
  });
  it('never start with the points that win', () => {
    for (let step = 1; step <= RUN_MAX_STEP; step++) expect(runRivalStart(step), `match ${step}`).toBeLessThan(RUN_POINTS);
  });
  it('leaves matches 1 to 18 as they were, in both the version and the numbers', () => {
    expect(Array.from({ length: 18 }, (_, i) => { const c = at(i + 1); return [runVersion(i + 1), c.start[1], c.size[1], c.float[1], c.rival!.react, c.rival!.err, c.rival!.jumpP, Math.round(c.rival!.speed * 1e4) / 1e4]; })).toEqual([
      [1, 0, 1, 1, 14, 49, 0.45, 0.78], [1, 0, 1, 1, 12, 42, 0.53, 0.83], [1, 0, 1, 1, 10, 34, 0.61, 0.87],
      [1, 0, 1, 1, 7, 22, 0.7, 0.92], [1, 0, 1, 1, 6, 18, 0.77, 0.95], [1, 0, 1, 1, 5, 13, 0.84, 0.97],
      [1, 0, 1, 1, 3, 7, 0.92, 1], [1, 0, 1.05, 1, 3, 6, 0.94, 1.03], [1, 0, 1.1, 1, 3, 5, 0.97, 1.06],
      [1, 0, 1.15, 1, 2, 4, 1, 1.1], [1, 1, 1.15, 1, 2, 4, 1, 1.133], [1, 1, 1.15, 1, 2, 4, 1, 1.166], [1, 2, 1.15, 1, 2, 4, 1, 1.199], [1, 2, 1.15, 1, 2, 4, 1, 1.232],
      [1, 3, 1.15, 1, 2, 4, 1, 1.265], [1, 3, 1.15, 1, 2, 4, 1, 1.298], [1, 4, 1.15, 1, 2, 4, 1, 1.331], [1, 4, 1.15, 1, 2, 4, 1, 1.364],
    ]);
  });
  it('plays a match of version 1 after match 18 as the client that started it: against rival 18', () => {
    for (const step of [19, 60, RUN_MAX_STEP]) expect(at(step, [], 1)).toEqual(at(18));
  });
  it('keeps the full effect of Dizzy on every rival', () => {
    for (const step of [18, 40, RUN_MAX_STEP]) expect(at(step, times('dizzy', 2)).err[1], `match ${step}`).toBe(24);
  });
  it('keeps the body of the last rival inside the limits of the body of the player, with every net and ball', () => {
    const body = at(RUN_MAX_STEP).size[1];
    for (const net of [0, 1, 2]) for (const ball of [0, 1, 2]) {
      expect(Math.round((GROUND - NET_TOP) * value('net', net)) - (BLOB_UP_Y + BLOB_R_UP) * body, `net ${net}`).toBeGreaterThanOrEqual(30);
      expect(2 * (BLOB_R_LOW * body + BALL_R0 * value('ball', ball)) / (NET_X - NET_W / 2), `ball ${ball}`).toBeLessThanOrEqual(0.4);
    }
  });
});

it('#3093 a card changes nothing inside a match, and a ticket with another card is another ticket', () => {
  const run = { v: 2 as const, step: 32, picks: FULL_SETS.ball }, paid = { ...run, card: 'gold' as const };
  expect(runConfig(paid)).toEqual(runConfig(run));
  expect([sameRun(run, paid), sameRun(paid, { ...run, card: 'xp' }), sameRun(paid, { ...paid })]).toEqual([false, false, true]);
});
