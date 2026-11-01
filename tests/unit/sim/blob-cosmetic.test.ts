import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { mkBlob } from '../../../src/sim/blob';
import { newMatchState, restartMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { pointFor } from '../../../src/sim/rules';
import { cfgFrom } from './helpers';

const COSMETIC_KEYS = ['wob', 'wobT', 'sway', 'shrinkT', 'landT', 'atWall'];

describe('blob cosmetics', () => {
  it('keeps render cosmetics together without a legacy sim face', () => {
    const b = mkBlob(200, '#ff7a1a', '#ffb066', 'Du');
    expect(b).not.toHaveProperty('face');
    expect(b).toHaveProperty('cos', { wob: 0, wobT: 0, sway: 0, shrinkT: 0, landT: -1, atWall: false });
    for (const key of COSMETIC_KEYS) expect(b).not.toHaveProperty(key);
  });

  it('never adds sim faces when scoring, ending or restarting a match', () => {
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);
    const cfg = cfgFrom({ mode: '2p', custom: { ...CUSTOM_DEFAULT, on: true, points: 2 }, turbo: false, setsMode: 1 });   // Ziel 2 über Custom-Regeln, targetScore ist seit #37 abgeleitet
    m.phase = 'play'; m.score = [0, 1];
    pointFor(m, 1, cfg, [], 'ground');
    expect(m.phase).toBe('over');
    for (const b of m.blobs) expect(b).not.toHaveProperty('face');
    expect(m.blobs[0]).toHaveProperty('cos.shrinkT', 110);
    restartMatch(m, cfg, seededRng(1));
    for (const b of m.blobs) {
      expect(b).not.toHaveProperty('face');
      expect(b).toHaveProperty('cos.shrinkT', 0);
    }
  });
});
