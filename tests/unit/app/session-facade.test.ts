import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSessionFacade, type SessionOps } from '../../../src/app/session-facade';
import { late } from '../../../src/app/late';

function setup() {
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
  const log: string[] = [];
  const op = (name: string, result?: unknown) => vi.fn(() => { log.push(name); return result; });
  const game = { newGame: op('newGame', true), pauseGame: op('pauseGame'), resumeGame: op('resumeGame'), startOrRestart: op('startOrRestart'), startMatch: op('startMatch'),
    toMainMenu: op('toMainMenu'), showTournament: op('showTournament'), leaveTournament: op('leaveTournament') } as unknown as SessionOps;
  const changed = vi.fn((replace?: boolean) => { log.push(`changed(${replace})`); });
  const deps = {} as never;
  const facade = createSessionFacade({ app, deps: () => deps, navigation: () => ({ changed }), game,
    rerollAfterQuit: () => { log.push('reroll'); }, afterMainMenu: () => { log.push('refreshBlob'); } });
  return { facade, game, changed, log, app, deps };
}

describe('session facade', () => {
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
    expect(f.log).toEqual(['reroll', 'toMainMenu', 'refreshBlob', 'leaveTournament']);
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
