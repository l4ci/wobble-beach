import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { gameOver, toMainMenu } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats } from '../../../src/sim/types';

const ms: MatchStats = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] };

function setup() {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = 'bot'; app.session.match.phase = 'play'; app.session.match.score = [14, 9];
  app.session.streaks[app.session.level] = { cur: 0, best: 0 };
  const deps = { rng: seededRng(1), openMenu() {}, burstConfetti() {}, buzz() {}, tourRecord() {}, saveStreak() {}, recordProfileGame: vi.fn() };
  return { app, deps };
}

describe('credit only goes through gameOver (#19 AC-3: quitting pays nothing)', () => {
  it('toMainMenu during play does not call recordProfileGame', () => {
    const { app, deps } = setup();
    toMainMenu(app, deps);
    expect(deps.recordProfileGame).not.toHaveBeenCalled();
    expect(app.session.match.phase).toBe('menu');
    expect(app.session.match.score).toEqual([0, 0]);
  });
  it('gameOver calls recordProfileGame exactly once with winner and stats', () => {
    const { app, deps } = setup();
    gameOver(app, 0, ms, deps);
    expect(deps.recordProfileGame).toHaveBeenCalledTimes(1);
    expect(deps.recordProfileGame).toHaveBeenCalledWith(0, ms);
  });
});
