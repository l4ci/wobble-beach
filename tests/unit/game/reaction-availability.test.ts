import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import type { GameMode } from '../../../src/config/rules';
import { reactionsAvailable, sendLocalReaction } from '../../../src/game/reaction-actions';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

/** A running local match in `mode`. */
function running(mode: GameMode) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = mode;
  app.session.match.phase = 'play';
  return app;
}

describe('reactions against a bot (#2161)', () => {
  it('are hidden when a bot plays: a bot match and a bot-only match', () => {
    for (const mode of ['bot', 'bots'] as const) {
      const app = running(mode);
      expect(reactionsAvailable(app), mode).toBe(false);
      expect(sendLocalReaction(app, 0, 'wave', 0), mode).toBe(false);
      expect(app.session.reactions.bubble(0, 0), mode).toBeNull();
    }
  });

  it('stay for two humans at one device', () => {
    for (const mode of ['2p', 'tournament'] as const) {
      const app = running(mode);
      expect(reactionsAvailable(app), mode).toBe(true);
      expect(sendLocalReaction(app, 0, 'wave', 0), mode).toBe(true);
    }
  });
});
