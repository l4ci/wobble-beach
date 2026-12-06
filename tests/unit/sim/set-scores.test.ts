import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { SimEvent } from '../../../src/sim/events';
import { newMatchState, restartMatch } from '../../../src/sim/match';
import { pointFor } from '../../../src/sim/rules';
import { seededRng } from '../../../src/sim/rng';
import { cfgFrom } from './helpers';

describe('MatchState.setScores (#114)', () => {
  it('keeps the final score of every finished set, including the last', () => {
    const cfg = cfgFrom({ mode: '2p', custom: { ...CUSTOM_DEFAULT, on: true, sets: 3, points: 2, deuce: false }, turbo: false, setsMode: 3 });
    const m = newMatchState([['#f00', '#f88'], ['#00f', '#88f']], ['A', 'B']), out: SimEvent[] = [];
    const point = (who: 0 | 1) => { m.phase = 'play'; pointFor(m, who, cfg, out, 'ground'); };
    point(0); point(0);                         // set 1: 2:0
    m.score = [0, 0]; point(1); point(1);       // set 2: 0:2
    m.score = [0, 0]; point(0); point(1); point(0);   // set 3: 2:1
    expect(m.sets).toEqual([2, 1]);
    expect(m.setScores).toEqual([[2, 0], [0, 2], [2, 1]]);
    expect(m.phase).toBe('over');
  });
  it('restartMatch clears the set scores', () => {
    const cfg = cfgFrom({ mode: '2p', custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 });
    const m = newMatchState([['#f00', '#f88'], ['#00f', '#88f']], ['A', 'B']);
    m.setScores.push([15, 9]);
    restartMatch(m, cfg, seededRng(1));
    expect(m.setScores).toEqual([]);
  });
});
