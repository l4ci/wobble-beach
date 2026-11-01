import { describe, expect, it } from 'vitest';
import { createAppState, type AppState } from '../../../src/game/state';
import { leaveTournament, tickGame, toMainMenu, type TickDeps } from '../../../src/game/session';
import { setFace } from '../../../src/game/faces';
import { defaultSkinRef } from '../../../src/storage/skin';
import type { Profile } from '../../../src/storage/types';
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

describe('Menü betreten setzt Gesichter und Skins zurück', () => {
  const custom = { id: 'bumps', parts: ['cap'] };
  const prof = { skin: custom } as Profile;
  for (const [name, run] of [
    ['leaveTournament', (app: AppState) => leaveTournament(app, { rng: seededRng(1), openMenu() {} })],
    ['toMainMenu', (app: AppState) => toMainMenu(app, { rng: seededRng(1), openMenu() {} })],
  ] as const) {
    for (const withProfile of [true, false]) {
      it(`${name} ${withProfile ? 'mit' : 'ohne'} Profil`, () => {
        const { app } = setup();
        app.session.profile = withProfile ? prof : null;
        setFace(app.session.faces, 0, 'cheer', -1);
        setFace(app.session.faces, 1, 'lost', -1);
        app.session.skins[0] = { id: 'x', parts: ['y'] } as never;
        app.session.skins[1] = { id: 'x', parts: ['y'] } as never;
        run(app);
        expect(app.session.faces[0].kind).toBe('neutral');
        expect(app.session.faces[1].kind).toBe('neutral');
        expect(app.session.skins[0]).toEqual(withProfile ? custom : defaultSkinRef());
        expect(app.session.skins[1]).toEqual(defaultSkinRef());
      });
    }
  }
});
