import { describe, expect, it } from 'vitest';
import { setHistory } from '../../../src/sim/set-history';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { pointFor } from '../../../src/sim/rules';
import { seededRng } from '../../../src/sim/rng';
import { cfgFrom } from './helpers';
import { IDLE_FRAME } from '../../../src/net/lockstep';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';

describe('ordered set history', () => {
  it('keeps capacity, unplayed slots, invalid pairs and single-set suppression separate', () => {
    expect(setHistory(3, [])).toEqual([null, null, null]);
    expect(setHistory(3, [[15, 1], [15, 2]])).toEqual([0, 0, null]);
    expect(setHistory(5, [[15, 1], [2, 15], [15, 9], [10, 15], [16, 14]])).toEqual([0, 1, 0, 1, 0]);
    expect(setHistory(1, [[15, 1]])).toEqual([]);
    expect(setHistory(3, [[15, 15], [NaN, 15], [-1, 15]])).toEqual([null, null, null]);
    expect(setHistory(3, [[15, 1], [2, 15], [15, 9], [10, 15]])).toHaveLength(3);
  });
  it('tracks actual completed sets through nextSet, position changes, final result and rematch', () => {
    const rng = seededRng(1);
    const cfg = cfgFrom({ mode: '2p', custom: { ...CUSTOM_DEFAULT, on: true, sets: 3, points: 2, deuce: false }, turbo: false, setsMode: 3 });
    const m = newMatchState([['red', 'pink'], ['blue', 'cyan']], ['A', 'B']);
    const win = (who: 0 | 1) => { m.phase = 'play'; m.score[who] = 1; pointFor(m, who, cfg, [], 'ground'); };
    win(1);
    expect(setHistory(cfg.sets, m.setScores)).toEqual([1, null, null]);
    while (m.phase === 'setend') stepMatch(m, cfg, [IDLE_FRAME, IDLE_FRAME], rng);
    expect(m.score).toEqual([0, 0]);
    m.blobs[0].x = 600; m.blobs[1].x = 200;
    expect(setHistory(cfg.sets, m.setScores)).toEqual([1, null, null]);
    win(1);
    expect(m.phase).toBe('over');
    expect(setHistory(cfg.sets, m.setScores)).toEqual([1, 1, null]);
    restartMatch(m, cfg, rng);
    expect(setHistory(cfg.sets, m.setScores)).toEqual([null, null, null]);
  });
});
