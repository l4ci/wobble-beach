/** #2527: which sides are one point from winning the match, from the match rules (presentation reads it). */
import { describe, expect, it } from 'vitest';
import { matchPointSides } from '../../../src/sim/rules';
import type { MatchConfig, MatchState, Side } from '../../../src/sim/types';
import { config, fresh, score } from './modifier-support';

const rules = (over: Partial<Pick<MatchConfig, 'targetScore' | 'sets' | 'deuce' | 'timeLimit'>>): MatchConfig =>
  ({ ...config(), targetScore: 15, sets: 1, deuce: false, timeLimit: 0, ...over });
const at = (pts: [number, number], sets: [number, number] = [0, 0], clock = 0): MatchState => {
  const m = fresh(); m.score = pts; m.sets = sets; m.clock = clock; return m;
};

describe('#2527 matchPointSides', () => {
  it('first match point: one point from the target in a single set', () => {
    expect(matchPointSides(at([14, 10]), rules({}))).toEqual([0]);
    expect(matchPointSides(at([9, 14]), rules({}))).toEqual([1]);
  });
  it('no match point further away', () => {
    expect(matchPointSides(at([13, 10]), rules({}))).toEqual([]);
  });
  it('repeated: still a match point after the trailing side saves one', () => {
    expect(matchPointSides(at([14, 11]), rules({}))).toEqual([0]);
    expect(matchPointSides(at([14, 13]), rules({}))).toEqual([0]);
  });
  it('both players: level one point from the target without win-by-two', () => {
    expect(matchPointSides(at([14, 14]), rules({}))).toEqual([0, 1]);
  });
  it('win by two: level is no match point, the advantage is', () => {
    const cfg = rules({ deuce: true });
    expect(matchPointSides(at([14, 14]), cfg)).toEqual([]);
    expect(matchPointSides(at([15, 14]), cfg)).toEqual([0]);
    expect(matchPointSides(at([20, 21]), cfg)).toEqual([1]);
    expect(matchPointSides(at([14, 13]), cfg)).toEqual([0]);
  });
  it('a set point that cannot end the match is no match point', () => {
    const cfg = rules({ sets: 3 });
    expect(matchPointSides(at([14, 10], [0, 0]), cfg)).toEqual([]);
    expect(matchPointSides(at([14, 10], [0, 1]), cfg)).toEqual([]);
    expect(matchPointSides(at([10, 14], [0, 1]), cfg)).toEqual([1]);
    expect(matchPointSides(at([14, 14], [1, 0]), cfg)).toEqual([0]);
  });
  it('uses the rules target, not a fixed number', () => {
    expect(matchPointSides(at([4, 0]), rules({ targetScore: 5 }))).toEqual([0]);
    expect(matchPointSides(at([0, 0]), rules({ targetScore: 1 }))).toEqual([0, 1]);
  });
  it('time over at a level score: the next point wins for either side', () => {
    const cfg = rules({ timeLimit: 60 * 60 });
    expect(matchPointSides(at([3, 3], [0, 0], 60 * 60), cfg)).toEqual([0, 1]);
    expect(matchPointSides(at([3, 3], [0, 0], 60 * 60 - 1), cfg)).toEqual([]);
  });
  it('agrees with pointFor: a side has match point exactly when its next point ends the game', () => {
    for (const cfg of [rules({}), rules({ deuce: true }), rules({ sets: 3 }), rules({ sets: 5, deuce: true, targetScore: 10 }), rules({ timeLimit: 600 })]) {
      for (let a = 0; a <= 17; a++) for (let b = 0; b <= 17; b++) for (const sets of [[0, 0], [1, 0], [1, 2], [2, 2]] as [number, number][]) {
        for (const clock of [0, 600]) {
          const sides = matchPointSides(at([a, b], sets, clock), cfg);
          for (const side of [0, 1] as Side[]) {
            const m = at([a, b], sets, clock);
            const ends = score(m, side, cfg).find(e => e.kind === 'point');
            expect(sides.includes(side), `${a}:${b} sets ${sets} clock ${clock} side ${side}`).toBe(ends?.kind === 'point' && ends.ends === 'game');
          }
        }
      }
    }
  });
});
