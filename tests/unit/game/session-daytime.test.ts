import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame, onMatchRestarted, pickSetDaytime, toMainMenu, showTournament } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

function setup() {
  const rng = seededRng(1);
  const app = createAppState({ rng, ballStyleCount: 3 });
  const deps = {
    rng, ballStyleCount: 3, profileOf: () => null,
    openMenu: () => {}, closeMenu: () => {}, flashControlHint: () => {}, showTournamentUi: () => {},
  };
  return { app, deps };
}
const fixed = (v: number) => ({ next: () => v });

describe('Tageszeit im Session-Zustand', () => {
  it('startet als Mittag (Menü, Setup)', () => {
    expect(setup().app.session.daytime).toBe('noon');
  });
  it('newGame würfelt über den injizierten Rng', () => {
    const { app, deps } = setup();
    newGame(app, { ...deps, rng: fixed(0.99) });
    expect(app.session.daytime).toBe('deepnight');
    newGame(app, { ...deps, rng: fixed(0.01) });
    expect(app.session.daytime).toBe('dawn');
  });
  it('onMatchRestarted (Bot vs. Bot) würfelt neu', () => {
    const { app, deps } = setup();
    onMatchRestarted(app, { ...deps, rng: fixed(0.8) });
    expect(app.session.daytime).toBe('night');
  });
  it('pickSetDaytime (Satzwechsel) würfelt neu', () => {
    const { app } = setup();
    pickSetDaytime(app, fixed(0.8));
    expect(app.session.daytime).toBe('night');
  });
  it('ein Pin (Test-Hook) hat Vorrang vor dem Rng', () => {
    const { app, deps } = setup();
    app.session.daytimePin = 'noon';
    newGame(app, { ...deps, rng: fixed(0.99) });
    expect(app.session.daytime).toBe('noon');
    pickSetDaytime(app, fixed(0.99));
    expect(app.session.daytime).toBe('noon');
  });
  it('Menü und Spielplan zeigen immer Mittag', () => {
    const { app, deps } = setup();
    for (const leave of [toMainMenu, showTournament]) {
      app.session.daytime = 'night';
      leave(app, deps);
      expect(app.session.daytime).toBe('noon');
    }
  });
});
