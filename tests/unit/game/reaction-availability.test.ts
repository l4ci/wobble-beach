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

describe('reactions and bots (#2197 reverses the #2161 bot gate)', () => {
  it('a player against a bot can react: bots react too, so the player answers', () => {
    const app = running('bot');
    expect(reactionsAvailable(app)).toBe(true);
    expect(sendLocalReaction(app, 0, 'wave', 0)).toBe(true);
    expect(app.session.reactions.bubble(0, 0)?.id).toBe('wave');
  });

  it('a bot-only match has no player to react', () => {
    const app = running('bots');
    expect(reactionsAvailable(app)).toBe(false);
    expect(sendLocalReaction(app, 0, 'wave', 0)).toBe(false);
    expect(app.session.reactions.bubble(0, 0)).toBeNull();
  });

  it('stay for two humans at one device', () => {
    for (const mode of ['2p', 'tournament'] as const) {
      const app = running(mode);
      expect(reactionsAvailable(app), mode).toBe(true);
      expect(sendLocalReaction(app, 0, 'wave', 0), mode).toBe(true);
    }
  });
});
