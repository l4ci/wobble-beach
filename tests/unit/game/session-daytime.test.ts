import { ARENAS } from '../../../src/config/arenas';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { selectCareer } from '../../../src/game/career';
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
  it('draws a standard single-set arena afresh, ignoring inactive settings', () => {
    const { app, deps } = setup(), s = app.session;
    s.custom = { ...s.custom, on: false, arena: 8, daytime: 2 };
    for (const [seed, arena] of ARENAS.entries()) {
      newGame(app, { ...deps, rng: fixed(seed / 0x100000000) });
      expect(s.arena).toBe(arena);
      expect(s.daytime).toBe('dawn');
    }
    toMainMenu(app, deps);
    expect(s.arena).toBeUndefined();
  });
  it('keeps the arena and gives every set of a standard best of five a different light', () => {
    const { app, deps } = setup(), s = app.session;
    s.setsMode = 5;
    newGame(app, deps);
    const { arena, localRng } = s, start = localRng!.state();
    const seen = new Set([s.daytime]);
    for (const score of [[1, 0], [1, 1], [1, 2], [2, 2]] as [number, number][]) {
      s.match.sets = score;
      pickSetDaytime(app);
      expect(s.arena).toBe(arena);
      expect(seen.has(s.daytime)).toBe(false);
      seen.add(s.daytime);
    }
    expect(localRng!.state()).toBe(start);
  });
  it('keeps a custom light and arena fixed in every set', () => {
    const { app, deps } = setup(), s = app.session;
    s.custom = { ...s.custom, on: true, sets: 3, arena: 3, daytime: 4 };
    newGame(app, deps);
    s.match.sets = [0, 1];
    pickSetDaytime(app);
    expect(s.arena).toBe('jungle');
    expect(s.daytime).toBe('dusk');
  });
  it('plays all twenty career opponents on their home courts, including retries and boss sets', () => {
    const { app, deps } = setup(), s = app.session;
    s.custom = { ...s.custom, on: true, arena: 2, daytime: 4 };
    const saved = { ...s.custom };
    expect(new Set(CAREER_OPPONENTS.map(o => o.arena))).toEqual(new Set(ARENAS));
    for (const o of CAREER_OPPONENTS) {
      selectCareer(s, o.id);
      for (let attempt = 0; attempt < 2; attempt++) {
        newGame(app, deps);
        expect([s.arena, s.daytime]).toEqual([o.arena, o.daytime]);
        if (o.boss) {
          s.match.sets = [1, 0];
          pickSetDaytime(app);
          expect([s.arena, s.daytime]).toEqual([o.arena, o.daytime]);
        }
      }
    }
    expect(s.custom).toEqual(saved);
  });
  it('a pin (test hook) takes precedence over the Rng', () => {
    const { app, deps } = setup();
    app.session.daytimePin = 'noon';
    newGame(app, { ...deps, rng: fixed(0.99) });
    expect(app.session.daytime).toBe('noon');
    pickSetDaytime(app);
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
      pickSetDaytime(regular.app); pickSetDaytime(purist.app);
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
