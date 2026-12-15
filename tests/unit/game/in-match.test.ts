import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { inMatch } from '../../../src/game/in-match';
import { seededRng } from '../../../src/sim/rng';
import type { Phase } from '../../../src/sim/types';

// Presence (#2327): every mode of the player's own counts as a match while it runs; menus, the attract match and a bots watch do not.
describe('2327 inMatch', () => {
  const app = () => createAppState({ createFxState, rng: seededRng(1) });
  it('a local match of the player counts from the countdown until it is over, in every mode', () => {
    for (const mode of ['bot', '2p', 'tournament'] as const) {
      const a = app();
      a.session.mode = mode;
      const at = (phase: Phase) => { a.session.match.phase = phase; return inMatch(a); };
      expect(['menu', 'tourney', 'over'].map(p => at(p as Phase)), mode).toEqual([false, false, false]);
      expect(['countdown', 'serve', 'play', 'point', 'setend', 'paused'].map(p => at(p as Phase)), mode).toEqual([true, true, true, true, true, true]);
    }
  });
  it('the attract match and a bots watch do not count', () => {
    const a = app();
    a.session.match.phase = 'play';
    a.session.mode = 'bots';
    expect(inMatch(a)).toBe(false);
    a.session.mode = 'bot';
    a.session.attract = { prevMode: 'bot' };
    expect(inMatch(a)).toBe(false);
  });
  it('an online match counts while it is live', () => {
    const a = app();
    a.session.mode = 'online';
    expect(inMatch(a)).toBe(false);
    a.session.online.phase = 'playing';
    expect(inMatch(a)).toBe(true);
    a.session.online.phase = 'ended';
    expect(inMatch(a)).toBe(false);
  });
});
