import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSessionFacade, type SessionOps } from '../../../src/app/session-facade';
import { late } from '../../../src/app/late';

function setup(withTracker = false, beforeNewMatch?: () => boolean) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const log: string[] = [];
  const op = (name: string, result?: unknown) => vi.fn(() => { log.push(name); return result; });
  const game = { newGame: op('newGame', true), pauseGame: op('pauseGame'), resumeGame: op('resumeGame'), startOrRestart: op('startOrRestart'), startMatch: op('startMatch'),
    toMainMenu: op('toMainMenu'), showTournament: op('showTournament') } as unknown as SessionOps;
  const changed = vi.fn((replace?: boolean) => { log.push(`changed(${replace})`); });
  const deps = {} as never;
  const started = vi.fn();
  const facade = createSessionFacade({ app, deps: () => deps, navigation: () => ({ changed }), game,
    rerollAfterQuit: () => { log.push('reroll'); }, afterMainMenu: () => { log.push('refreshBlob'); },
    ...(withTracker ? { matchStarted: started } : {}), ...(beforeNewMatch ? { beforeNewMatch } : {}) });
  return { facade, game, changed, log, app, deps, started };
}

describe('session facade', () => {
  it('refuses a fresh match or rematch when its captured weekly event has expired', () => {
    const confirmNewEvent = vi.fn(() => false);
    const f = setup(true, confirmNewEvent);
    f.app.session.match.phase = 'over';
    expect(f.facade.newGame()).toBe(false);
    f.facade.startMatch();
    f.facade.startOrRestart();
    expect(confirmNewEvent).toHaveBeenCalledTimes(3);
    expect(f.game.newGame).not.toHaveBeenCalled();
    expect(f.game.startMatch).not.toHaveBeenCalled();
    expect(f.game.startOrRestart).not.toHaveBeenCalled();
    expect(f.started).not.toHaveBeenCalled();
    expect(f.changed).not.toHaveBeenCalled();
  });
  it('can resume an old event after the boundary without re-admitting the match', () => {
    const admit = vi.fn(() => false);
    const f = setup(false, admit);
    f.app.session.match.phase = 'paused';
    f.facade.startMatch();
    f.facade.resumeGame();
    expect(admit).not.toHaveBeenCalled();
    expect(f.game.startMatch).toHaveBeenCalledOnce();
    expect(f.game.resumeGame).toHaveBeenCalledOnce();
  });
  it.each([
    ['newGame', 'changed(true)'], ['pauseGame', 'changed(true)'], ['resumeGame', 'changed(true)'], ['startOrRestart', 'changed(true)'],
    ['startMatch', 'changed(false)'],
  ] as const)('%s changes the session, then notifies navigation exactly once (%s)', (name, call) => {
    const f = setup();
    f.facade[name]();
    expect(f.log).toEqual([name, call]);
    expect(f.changed).toHaveBeenCalledTimes(1);
  });
  it('passes the app, the deps and the pause reason to the game layer and returns the started flag', () => {
    const f = setup();
    expect(f.facade.newGame()).toBe(true);
    f.facade.pauseGame('menu');
    expect(f.game.pauseGame).toHaveBeenCalledWith(f.app, f.deps, 'menu');
  });
  it('leaves URL writes for the main menu and tournament exit to the router', () => {
    const f = setup();
    f.facade.toMainMenu(); f.facade.leaveTournament();
    expect(f.log).toEqual(['reroll', 'toMainMenu', 'refreshBlob', 'toMainMenu']);
    expect(f.changed).not.toHaveBeenCalled();
  });
  it('draws the next Random pick before the bracket shows, then notifies navigation once', () => {
    const f = setup();
    f.facade.showTournament();
    expect(f.log).toEqual(['reroll', 'showTournament', 'changed(true)']);
    expect(f.changed).toHaveBeenCalledTimes(1);
  });
  it('announces steps outside game/ as a replacing change', () => {
    const f = setup();
    f.facade.announce();
    expect(f.log).toEqual(['changed(true)']);
  });
});

describe('late', () => {
  it('forwards reads, writes and calls after bind and throws before', () => {
    const slot = late<{ n: number; inc(): number }>('counter');
    expect(slot.bound).toBe(false);
    expect(() => slot.ref.inc()).toThrow('counter was used before bootstrap built it');
    const target = { n: 1, inc() { return ++this.n; } };
    slot.bind(target);
    expect(slot.bound).toBe(true);
    expect(slot.ref.inc()).toBe(2);
    slot.ref.n = 5;
    expect(target.n).toBe(5);
  });
  it('forwards calls of a bound function', () => {
    const slot = late<(x: number) => number>('fn');
    expect(() => slot.ref(1)).toThrow();
    slot.bind(x => x + 1);
    expect(slot.ref(1)).toBe(2);
  });
});

describe('session facade match start tracking', () => {
  /** A game op that starts a match the way `game/session` does: it bumps the match identity. */
  const starts = (f: ReturnType<typeof setup>, name: 'newGame' | 'startMatch' | 'startOrRestart') => {
    (f.game[name] as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => { f.app.session.matchIdentity++; return true; });
  };
  it.each([['newGame', 'new'], ['startMatch', 'new'], ['startOrRestart', 'rematch']] as const)('%s reports one started match with the current mode, as %s', (name, how) => {
    const f = setup(true); starts(f, name); f.app.session.mode = 'tournament';
    f.facade[name]();
    expect(f.started).toHaveBeenCalledTimes(1);
    expect(f.started).toHaveBeenCalledWith('tournament', how);
  });
  it('a rematch (second start) reports a second match, as a rematch', () => {
    const f = setup(true); starts(f, 'startOrRestart'); f.app.session.mode = 'bot';
    f.facade.startOrRestart(); f.facade.startOrRestart();
    expect(f.started.mock.calls).toEqual([['bot', 'rematch'], ['bot', 'rematch']]);
  });
  it.each(['newGame', 'startMatch', 'startOrRestart'] as const)('%s reports nothing when no match started (resume, input conflict, online)', name => {
    const f = setup(true);
    f.facade[name]();
    expect(f.started).not.toHaveBeenCalled();
  });
  it('works without a tracker', () => {
    const f = setup(false); starts(f, 'newGame');
    expect(() => f.facade.newGame()).not.toThrow();
  });
});
