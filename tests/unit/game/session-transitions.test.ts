import { describe, expect, it } from 'vitest';
import { createAppState, type AppState } from '../../../src/game/state';
import { leaveTournament, showTournament, toMainMenu, newGame, onMatchRestarted, startOrRestart, pauseGame, resumeGame, startMatch } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { setCameraTarget, stepCamera, wardrobeTarget } from '../../../src/game/camera';
import { applyCamera, setFit, view } from '../../../src/render/view';

function setup() {
  const rng = seededRng(1);
  const app = createAppState({ rng, ballStyleCount: 3 });
  const calls: string[] = [];
  const deps = {
    rng, ballStyleCount: 3, profileOf: () => null,
    openMenu: (k: string) => calls.push('open:' + k),
    closeMenu: () => calls.push('close'),
    flashControlHint: (on: boolean) => calls.push('hint:' + on),
    showTournamentUi: () => calls.push('tourUi'),
  };
  return { app, rng, calls, deps };
}
function dirty(app: AppState) {
  const s = app.session;
  s.match.phase = 'over'; s.tour.stage = 'running';
  s.match.score = [5, 3]; s.match.sets = [1, 0];
  s.match.blobs[0].x = 12345;
  s.match.blobs[0].cos.shrinkT = 9;
  for (const b of s.match.blobs) { b.cos.wob = 0.3; b.cos.wobT = 4; b.cos.sway = -0.2; b.wobV = 0.1; b.swayV = 0.5; }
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
  for (const b of s.match.blobs) expect([b.cos.wob, b.cos.wobT, b.cos.sway, b.wobV, b.swayV]).toEqual([0, 0, 0, 0, 0]);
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
  for (const [name, run] of [['newGame', newGame], ['onMatchRestarted', onMatchRestarted]] as const) {
    it(`${name} räumt Nachricht und Konfetti`, () => {
      const { app, deps } = setup(); dirty(app);
      run(app, deps);
      expect(app.session.hud.msgTimer).toBe(0); expect(app.session.hud.message).toBe('');
      expect(app.session.fxState.confetti.length).toBe(0);
    });
  }
});

describe('Spielende, Pause und Start', () => {
  it('startOrRestart im Turnier zeigt den Spielplan', () => {
    const { app, deps, calls } = setup(); dirty(app);
    app.session.mode = 'tournament';
    startOrRestart(app, deps);
    expect(app.session.match.phase).toBe('tourney');
    expectIdle(app); expect(calls).toEqual(['tourUi']);
  });
  it('startOrRestart ohne Turnier startet ein neues Spiel', () => {
    const { app, deps, calls } = setup(); dirty(app);
    app.session.mode = 'bot';
    startOrRestart(app, deps);
    expect(app.session.match.phase).toBe('countdown');
    expect(app.session.match.score).toEqual([0, 0]); expect(calls).toEqual([]);
  });
  it('startOrRestart tut außerhalb von over nichts', () => {
    const { app, deps, calls } = setup();
    app.session.match.phase = 'play'; startOrRestart(app, deps);
    expect(app.session.match.phase).toBe('play'); expect(calls).toEqual([]);
  });
  it('pauseGame und resumeGame stellen die Phase wieder her', () => {
    const { app, deps, calls } = setup();
    app.session.match.phase = 'play';
    pauseGame(app, deps);
    expect(app.session.match.phase).toBe('paused'); expect(app.session.pausedFrom).toBe('play');
    resumeGame(app, deps);
    expect(app.session.match.phase).toBe('play'); expect(calls).toEqual(['open:pause', 'close']);
  });
  it('startMatch aus dem Menü startet ein neues Spiel', () => {
    const { app, deps, calls } = setup();
    app.session.mode = 'bot';
    startMatch(app, deps);
    expect(app.session.match.phase).toBe('countdown'); expect(calls).toEqual(['close', 'hint:true']);
  });
  it('Match mitten im Rück-Tween der Umkleide startet im ersten Frame mit Zoom 1', () => {
    const { app, deps } = setup();
    app.session.mode = 'bot';
    setFit(800, 600, 1);
    setCameraTarget(app.session.camera, wardrobeTarget(false, 200, 407), 350);
    stepCamera(app.session.camera, 100);
    expect(app.session.camera.cur.zoom).toBeGreaterThan(1);
    startMatch(app, deps);
    applyCamera(app.session.camera.cur);   // erster Frame des Matches, vor jedem stepCamera
    expect(view.s).toBe(1); expect(view.ox).toBe(0); expect(view.oy).toBe(0);
  });
  it('startMatch aus der Pause setzt nur fort', () => {
    const { app, deps, calls } = setup();
    app.session.match.phase = 'play'; pauseGame(app, deps); calls.length = 0;
    startMatch(app, deps);
    expect(app.session.match.phase).toBe('play'); expect(calls).toEqual(['close']);
  });
});
