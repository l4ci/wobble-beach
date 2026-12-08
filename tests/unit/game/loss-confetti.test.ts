import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { gameOver } from '../../../src/game/session';
import type { GameMode } from '../../../src/config/rules';
import { seededRng } from '../../../src/sim/rng';
import type { MatchStats, Side } from '../../../src/sim/types';

const ms: MatchStats = { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] };

function setup(mode: GameMode, onlineSide: Side = 0) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = mode; app.session.online.side = onlineSide;
  app.session.streaks[app.session.level] = { cur: 0, best: 0 };
  const deps = { burstConfetti: vi.fn(), buzz() {}, tourRecord() {}, saveStreak() {}, recordProfileGame() {} };
  return { app, deps };
}

// #2162 AC-2: the result after a loss plays no confetti; a win keeps it. Two people on one device always have a winner to cheer.
describe('confetti only for a win on this device', () => {
  it.each([
    ['bot', 0, 0, false], ['bot', 1, 0, true],
    ['online', 0, 0, false], ['online', 1, 0, true], ['online', 0, 1, true], ['online', 1, 1, false],
    ['2p', 0, 0, false], ['2p', 1, 0, false], ['tournament', 1, 0, false], ['bots', 1, 0, false],
  ] as const)('%s: winner %i, device side %i lost: %s', (mode, winner, side, lost) => {
    const { app, deps } = setup(mode, side);
    gameOver(app, winner, ms, deps);
    expect(deps.burstConfetti).toHaveBeenCalledTimes(lost ? 0 : 1);
  });
});
