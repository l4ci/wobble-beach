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

describe('daytime in the session state', () => {
  it('starts as noon (menu, setup)', () => {
    expect(setup().app.session.daytime).toBe('noon');
  });
  it('newGame rolls via the injected Rng', () => {
    const { app, deps } = setup();
    newGame(app, { ...deps, rng: fixed(0.99) });
    expect(app.session.daytime).toBe('deepnight');
    newGame(app, { ...deps, rng: fixed(0.01) });
    expect(app.session.daytime).toBe('dawn');
  });
  it('onMatchRestarted (bot vs bot) rolls again', () => {
    const { app, deps } = setup();
    onMatchRestarted(app, { ...deps, rng: fixed(0.8) });
    expect(app.session.daytime).toBe('night');
  });
  it('pickSetDaytime (set change) rolls again', () => {
    const { app } = setup();
    pickSetDaytime(app, fixed(0.8));
    expect(app.session.daytime).toBe('night');
  });
  it('a pin (test hook) takes precedence over the Rng', () => {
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
  it('menu and bracket always show noon', () => {
    const { app, deps } = setup();
    for (const leave of [toMainMenu, showTournament]) {
      app.session.daytime = 'night';
      leave(app, deps);
      expect(app.session.daytime).toBe('noon');
    }
  });
});
