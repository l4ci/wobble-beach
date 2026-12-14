import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame, startMatch, startOrRestart } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { nextMatch, startRun } from '../../../src/tournament/run';
import { newPlayerStats } from '../../../src/tournament/model';

const setup = () => {
  const rng = seededRng(31), app = createAppState({ createFxState, rng });
  app.session.mode = '2p'; app.session.devs = ['mouse', 'mouse'];
  const deps = {
    rng, profileOf: () => null, closeMenu: vi.fn(), flashControlHint: vi.fn(), showTournamentUi: vi.fn(),
    inputEnvironment: () => ({ hasFine: true, hasCoarse: true, hasTilt: true, gamepads: 0 }),
    showInputAssignments: vi.fn(),
  };
  return { app, deps };
};

describe('manual input conflict start guard', () => {
  it('a direct start preserves the match and requests explicit assignment', () => {
    const { app, deps } = setup();
    const before = structuredClone(app.session.match);
    newGame(app, deps);
    expect(app.session.match).toEqual(before);
    expect(deps.showInputAssignments).toHaveBeenCalledOnce();
    expect(app.session.devs).toEqual(['mouse', 'mouse']);
  });
  it('setup and keyboard restart cannot bypass the same guard', () => {
    const { app, deps } = setup();
    startMatch(app, deps);
    expect(deps.closeMenu).not.toHaveBeenCalled();
    expect(deps.flashControlHint).not.toHaveBeenCalled();
    app.session.match.phase = 'over';
    startOrRestart(app, deps);
    expect(app.session.match.phase).toBe('over');
    expect(deps.showInputAssignments).toHaveBeenCalledTimes(2);
  });
  it('an explicit correction starts exactly those devices', () => {
    const { app, deps } = setup();
    app.session.devs[1] = 'wasd';
    startMatch(app, deps);
    expect(app.session.match.phase).toBe('countdown');
    expect(app.session.devs).toEqual(['mouse', 'wasd']);
    expect(deps.closeMenu).toHaveBeenCalledOnce();
  });
  it('a tournament pairing cannot bypass the guard or reassign its second player', () => {
    const { app, deps } = setup();
    app.session.mode = 'tournament';
    app.session.tour.players = ['A', 'B'].map(name => ({ name, color: 'Orange', device: 'tilt', profileId: null, stats: newPlayerStats() }));
    startRun(app.session.tour, deps.rng); nextMatch(app.session.tour);
    const before = structuredClone(app.session.match);
    newGame(app, deps);
    expect(app.session.match).toEqual(before);
    expect(app.session.tour.players.map(p => p.device)).toEqual(['tilt', 'tilt']);
    app.session.tour.cur!.b.device = 'wasd';
    app.session.tour.cur!.a.device = 'touch';
    newGame(app, deps);
    expect(app.session.match.phase).toBe('countdown');
    expect(app.session.devs).toEqual(['touch', 'wasd']);
  });
  // #2439: two people share the device in every tournament match, so one tilting side moves the other's screen.
  it('a tournament refuses tilt on one side and keeps both choices', () => {
    const { app, deps } = setup();
    app.session.mode = 'tournament';
    app.session.tour.players = ['A', 'B'].map(name => ({ name, color: 'Orange', device: 'touch', profileId: null, stats: newPlayerStats() }));
    startRun(app.session.tour, deps.rng); nextMatch(app.session.tour);
    app.session.tour.cur!.a.device = 'tilt';
    const before = structuredClone(app.session.match);
    newGame(app, deps);
    expect(app.session.match).toEqual(before);
    expect(deps.showInputAssignments).toHaveBeenCalledOnce();
    expect([app.session.tour.cur!.a.device, app.session.tour.cur!.b.device]).toEqual(['tilt', 'touch']);
  });
  it('a match of one player against a bot still starts on tilt', () => {
    const { app, deps } = setup();
    app.session.mode = 'bot'; app.session.devs = ['tilt', 'auto'];
    newGame(app, deps);
    expect(app.session.match.phase).toBe('countdown');
    expect(deps.showInputAssignments).not.toHaveBeenCalled();
  });
  it('requires two pads for two pad assignments and allows independent touch halves', () => {
    const { app, deps } = setup();
    app.session.devs = ['gamepad', 'gamepad'];
    newGame(app, deps);
    expect(app.session.match.phase).toBe('menu');
    deps.inputEnvironment = () => ({ hasFine: true, hasCoarse: true, hasTilt: true, gamepads: 2 });
    newGame(app, deps);
    expect(app.session.match.phase).toBe('countdown');
    app.session.devs = ['touch', 'touch'];
    newGame(app, deps);
    expect(app.session.match.phase).toBe('countdown');
  });
});
