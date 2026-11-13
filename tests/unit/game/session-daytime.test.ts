import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame, onMatchRestarted, pickSetDaytime, toMainMenu, showTournament } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

function setup() {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  const deps = {
    rng, profileOf: () => null,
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
  it('Purist keeps the same underlying time, pin and RNG through matches, sets and rematches', () => {
    const regular = setup(), purist = setup();
    purist.app.session.purist = true;
    for (const pin of [null, 'night'] as const) {
      regular.app.session.daytimePin = pin; purist.app.session.daytimePin = pin;
      for (const transition of [newGame, onMatchRestarted]) {
        transition(regular.app, regular.deps); transition(purist.app, purist.deps);
        expect(purist.app.session.daytime).toBe(regular.app.session.daytime);
        expect(purist.app.session.daytimePin).toBe(pin);
        expect(purist.deps.rng.state()).toBe(regular.deps.rng.state());
      }
      pickSetDaytime(regular.app, regular.deps.rng); pickSetDaytime(purist.app, purist.deps.rng);
      expect(purist.app.session.daytime).toBe(regular.app.session.daytime);
      expect(purist.app.session.daytimePin).toBe(pin);
      expect(purist.deps.rng.state()).toBe(regular.deps.rng.state());
    }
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
