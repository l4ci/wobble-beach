import { describe, expect, it } from 'vitest';
import { createAppState, type AppState } from '../../../src/game/state';
import { leaveTournament, showTournament, toMainMenu, newGame, onMatchRestarted } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

function setup() {
  const rng = seededRng(1);
  const app = createAppState({ rng, ballStyleCount: 3 });
  const calls: string[] = [];
  const deps = {
    rng, ballStyleCount: 3, profileOf: () => null,
    openMenu: (k: string) => calls.push('open:' + k),
    showTournamentUi: () => calls.push('tourUi'),
  };
  return { app, rng, calls, deps };
}
function dirty(app: AppState) {
  const s = app.session;
  s.match.score = [5, 3]; s.match.sets = [1, 0];
  s.match.blobs[0].x = 12345;
  s.match.blobs[0].cos.shrinkT = 9;
  s.hud.zoomFx = { text: 'x', color: '#fff', t: 0 };
  s.fxState.confetti.push({} as never);
  s.hud.msgTimer = 5; s.hud.message = 'hi';
}
function expectIdle(app: AppState) {
  const s = app.session;
  expect(s.match.score).toEqual([0, 0]);
  expect(s.match.sets).toEqual([0, 0]);
  expect(s.match.blobs[0].x).not.toBe(12345);
  expect(s.match.blobs[0].cos.shrinkT).toBe(0);
  expect(s.hud.zoomFx).toBeNull();
  expect(s.fxState.confetti.length).toBe(0);
}

describe('Übergänge nach idle teilen einen Reset', () => {
  it('toMainMenu', () => {
    const { app, deps, calls } = setup(); dirty(app);
    toMainMenu(app, deps);
    expect(app.session.match.phase).toBe('menu'); expect(app.session.tour.stage).toBe('setup');
    expectIdle(app); expect(calls).toEqual(['open:start']);
  });
  it('leaveTournament', () => {
    const { app, deps, calls } = setup(); dirty(app);
    leaveTournament(app, deps);
    expect(app.session.match.phase).toBe('menu'); expect(app.session.tour.stage).toBe('setup');
    expectIdle(app); expect(calls).toEqual(['open:start']);
  });
  it('showTournament', () => {
    const { app, deps, calls } = setup(); dirty(app);
    showTournament(app, deps);
    expect(app.session.match.phase).toBe('tourney');
    expectIdle(app); expect(calls).toEqual(['tourUi']);
  });
});

describe('Match-Reset steht einmal', () => {
  it('newGame und onMatchRestarted räumen Nachricht und Konfetti', () => {
    for (const run of [newGame, onMatchRestarted]) {
      const { app, deps } = setup(); dirty(app);
      run(app, deps);
      expect(app.session.hud.msgTimer).toBe(0); expect(app.session.hud.message).toBe('');
      expect(app.session.fxState.confetti.length).toBe(0);
    }
  });
});
