import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { tickGame, type TickDeps } from '../../../src/game/session';
import { setFace } from '../../../src/game/faces';
import { seededRng } from '../../../src/sim/rng';

function setup() {
  const rng = seededRng(1);
  const app = createAppState({ rng, ballStyleCount: 3 });
  const idle = { left: false, right: false, jump: false } as never;
  const deps: TickDeps = { rng, controls: () => [idle, idle], updateDecor() {}, sinks: { hud: app.session.hud, faces: app.session.faces } as never };
  return { app, deps };
}

describe('tickGame faces', () => {
  it('does not tick faces while paused, ticks otherwise', () => {
    const { app, deps } = setup();
    setFace(app.session.faces, 0, 'smash', 20);
    app.session.match.phase = 'paused';
    tickGame(app, deps);
    expect(app.session.faces[0].framesLeft).toBe(20);
    app.session.match.phase = 'play';
    tickGame(app, deps);
    expect(app.session.faces[0].framesLeft).toBe(19);
  });
});
