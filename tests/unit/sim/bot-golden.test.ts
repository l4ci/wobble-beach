import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { botControl } from '../../../src/sim/bot';
import { newMatchState } from '../../../src/sim/match';
import { sequenceRng } from '../../../src/sim/rng';
import type { BallState, BlobState, BotState, Control, Phase, Side } from '../../../src/sim/types';
import { cfgFrom, loadGolden } from './helpers';

interface BotCase {
  level: number; idx: Side; randoms: number[];
  state: { ball: BallState; blobs: BlobState[]; bots: BotState[]; score: [number, number]; frame: number; gameState: Phase };
  out: Control; consumed: number; botsAfter: BotState[];
}

describe('bot-control golden', () => {
  const cases = loadGolden<BotCase[]>('bot-control.json');
  it.each(cases.map((c, n) => [n, c] as const))('case %i', (_n, c) => {
    const cfg = cfgFrom({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, targetScore: 15, setsMode: 1, level: c.level });
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);
    m.phase = c.state.gameState; m.frame = c.state.frame; m.score = [...c.state.score];
    Object.assign(m.ball, c.state.ball);
    c.state.blobs.forEach((b, i) => Object.assign(m.blobs[i], b));
    c.state.bots.forEach((b, i) => Object.assign(m.bots[i], b));
    const rng = sequenceRng(c.randoms);
    const out = botControl(m, c.idx, cfg, rng);
    expect(out).toEqual(c.out);
    expect(rng.count).toBe(c.consumed);
    expect(m.bots).toEqual(c.botsAfter);
  });
});
