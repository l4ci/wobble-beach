import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState, type AppState } from '../../../src/game/state';
import { tickGame, toMainMenu, type TickDeps } from '../../../src/game/session';
import { showZoom } from '../../../src/game/hud-state';
import { setFace } from '../../../src/game/faces';
import { defaultSkinRef } from '../../../src/config/skin';
import type { Profile } from '../../../src/config/types';
import { seededRng } from '../../../src/sim/rng';

function setup() {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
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

describe('tickGame hud', () => {
  it('holds the zoom text while paused, advances it otherwise', () => {
    const { app, deps } = setup();
    showZoom(app.session.hud, '3', '#fff');
    app.session.match.phase = 'paused';
    tickGame(app, deps);
    tickGame(app, deps);
    expect(app.session.hud.zoomFx?.t).toBe(0);
    app.session.match.phase = 'play';
    tickGame(app, deps);
    expect(app.session.hud.zoomFx?.t).toBe(1);
  });
});

describe('entering the menu resets faces and skins', () => {
  const custom = { id: 'bumps', parts: ['cap'] };
  const prof = { skin: custom, color: 'Rot', inventory: ['bumps'] } as unknown as Profile;
  for (const [name, run] of [
    ['toMainMenu', (app: AppState) => toMainMenu(app, { rng: seededRng(1), openMenu() {} })],
  ] as const) {
    for (const withProfile of [true, false]) {
      it(`${name} ${withProfile ? 'with' : 'without'} profile`, () => {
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
