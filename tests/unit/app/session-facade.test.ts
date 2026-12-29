import { QUICK_RULES } from '../../../src/config/rules';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { playtestMoves, selectPlaytest, selectTrial } from '../../../src/game/playtest';
import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSessionFacade, type SessionOps } from '../../../src/app/session-facade';
import { late } from '../../../src/app/late';

let leaves = false;
function setup(withTracker = false, beforeNewMatch?: () => boolean) {
  leaves = false;
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const log: string[] = [];
  const op = (name: string, result?: unknown) => vi.fn(() => { log.push(name); return result; });
  const game = { newGame: op('newGame', true), pauseGame: op('pauseGame'), resumeGame: op('resumeGame'), startOrRestart: op('startOrRestart'), startMatch: op('startMatch'),
    toMainMenu: op('toMainMenu'), showTournament: op('showTournament'), giveUp: op('giveUp', true), giveUpLeaves: vi.fn(() => { log.push('giveUpLeaves'); return leaves; }) } as unknown as SessionOps;
  const changed = vi.fn((replace?: boolean) => { log.push(`changed(${replace})`); });
  const deps = {} as never;
  const started = vi.fn();
  const facade = createSessionFacade({ app, deps: () => deps, navigation: () => ({ changed }), game,
    rerollAfterQuit: () => { log.push('reroll'); }, afterMainMenu: () => { log.push('refreshBlob'); },
    ...(withTracker ? { matchStarted: started } : {}), ...(beforeNewMatch ? { beforeNewMatch } : {}) });
  return { facade, game, changed, log, app, deps, started };
}

describe('session facade', () => {
  it('2440 fences unpaid reward suppression to the match that actually started', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    let unpaid = true;
    const facade = createSessionFacade({
      app, deps: () => ({} as never), navigation: () => ({ changed() {} }),
      game: { startMatch: () => { app.session.matchIdentity++; } } as unknown as SessionOps,
      tickets: { start: () => ({ kind: 'now', ticket: null, unpaid }) } as never,
      rerollAfterQuit() {}, afterMainMenu() {},
    });
    facade.startMatch();
    expect(facade.unpaid()).toBe(true);
    app.session.matchIdentity++;
    expect(facade.unpaid()).toBe(false);
    unpaid = false; facade.startMatch();
    expect(facade.unpaid()).toBe(false);
  });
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
  it('a finished playtest match counts also when its rematch was left early, and only once (#2982)', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), left: boolean[] = [], s = app.session;
    const game = { startOrRestart: () => { s.match.phase = 'serve'; }, toMainMenu: () => { s.match.phase = 'menu'; } } as unknown as SessionOps;
    const facade = createSessionFacade({ app, deps: () => ({} as never), navigation: () => ({ changed() {} }), game, rerollAfterQuit() {}, afterMainMenu() {}, afterPlaytest: finished => { left.push(finished); } });
    selectPlaytest(s, 1);
    s.match.phase = 'over'; facade.startOrRestart(); facade.toMainMenu();
    s.match.phase = 'play'; facade.toMainMenu();
    s.match.phase = 'over'; facade.toMainMenu();
    expect(left).toEqual([true, false, true]);
  });
  it('3065 AC-3 a rematch asks for the active numbers and plays them, a trial keeps its own, and the vote is about the finished match', async () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session, left: unknown[] = [], next = { ...MOVES_STANDARD, spikePower: 1.2 };
    const game = { startOrRestart: () => { s.match.phase = 'serve'; s.matchIdentity++; }, toMainMenu: () => { s.match.phase = 'menu'; } } as unknown as SessionOps;
    const freshNumbers = vi.fn(async () => { s.playtestNumbers = next; });
    const facade = createSessionFacade({ app, deps: () => ({} as never), navigation: () => ({ changed() {} }), game, rerollAfterQuit() {}, afterMainMenu() {}, freshNumbers, afterPlaytest: (_f, _m, moves) => { left.push(moves); } });
    selectTrial(s, { typed: { ...next, spikePower: 1.9 }, now: MOVES_STANDARD, plays: 'typed' });
    s.match.phase = 'over'; facade.startOrRestart();
    expect([freshNumbers.mock.calls.length, playtestMoves(s)]).toEqual([0, { ...next, spikePower: 1.9 }]);
    selectPlaytest(s, 1); s.match.phase = 'over'; facade.startOrRestart();
    expect(s.match.phase).toBe('over');   // waits for the answer
    await vi.waitFor(() => { expect(s.match.phase).toBe('serve'); });
    expect(playtestMoves(s)).toEqual(next);
    facade.toMainMenu();
    expect(left).toEqual([MOVES_STANDARD]);
    // The rematch is played to its end: the vote is about its own set, not about the match before.
    s.playtestNumbers = MOVES_STANDARD; selectPlaytest(s, 1); s.match.phase = 'over'; facade.startOrRestart();
    await vi.waitFor(() => { expect(s.match.phase).toBe('serve'); });
    s.match.phase = 'over'; facade.toMainMenu();
    expect(left).toEqual([MOVES_STANDARD, next]);
  });
  it('3065 a trial match leads back to the numbers and asks for no vote', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), left: string[] = [], s = app.session;
    const game = { toMainMenu: () => { s.match.phase = 'menu'; s.matchVariant = null; } } as unknown as SessionOps;
    const facade = createSessionFacade({ app, deps: () => ({} as never), navigation: () => ({ changed() {} }), game, rerollAfterQuit() {}, afterMainMenu() {}, afterPlaytest: () => { left.push('vote'); }, afterTrial: () => { left.push('numbers'); } });
    selectTrial(s, { typed: MOVES_STANDARD, now: MOVES_STANDARD, plays: 'typed' }); s.match.phase = 'over'; facade.toMainMenu();
    selectPlaytest(s, 1); s.match.phase = 'over'; facade.toMainMenu();
    expect(left).toEqual(['numbers', 'vote']);
  });
  it('asks after an online playtest too: leaving clears its state first, and a finished one before a rematch counts (#2982)', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), left: unknown[] = [], s = app.session;
    const facade = createSessionFacade({ app, deps: () => ({} as never), navigation: () => ({ changed() {} }), game: { toMainMenu() {} } as unknown as SessionOps, rerollAfterQuit() {}, afterMainMenu() {}, afterPlaytest: (...a) => { left.push(a); } });
    const online = (phase: string, endReason: string | null, moves?: number) => { s.mode = 'online'; s.matchIdentity++; Object.assign(s.online, { phase, endReason, rules: { ...QUICK_RULES, ...(moves ? { moves } : {}) } }); };
    const leave = () => { facade.noteOnlinePlaytest(true); s.mode = 'bot'; Object.assign(s.online, { phase: 'idle', rules: { ...QUICK_RULES } }); facade.toMainMenu(); };
    online('ended', 'over', 1); leave();
    online('playing', null, 1); leave();
    online('ended', 'over', 1); facade.noteOnlinePlaytest(false); online('playing', null, 1); leave();
    online('ended', 'over'); leave();
    expect(left).toEqual([[true, 'online', 1], [false, 'online', expect.anything()], [true, 'online', 1]]);
  });
  it('leaves URL writes for the main menu and tournament exit to the router', () => {
    const f = setup();
    f.facade.toMainMenu(); f.facade.leaveTournament();
    expect(f.log).toEqual(['reroll', 'toMainMenu', 'refreshBlob', 'toMainMenu']);
    expect(f.changed).not.toHaveBeenCalled();
  });
  it('2410 a give-up before the first point takes the leave path of today and settles nothing', () => {
    const f = setup();
    leaves = true;
    f.facade.giveUp(1);
    expect(f.log).toEqual(['giveUpLeaves', 'reroll', 'toMainMenu', 'refreshBlob']);
    expect(f.game.giveUp).not.toHaveBeenCalled();
  });
  it('2410 a give-up after a played point goes to the game', () => {
    const f = setup();
    f.facade.giveUp(1);
    expect(f.log).toEqual(['giveUpLeaves', 'giveUp', 'changed(true)']);
    expect(f.game.giveUp).toHaveBeenCalledWith(f.app, f.deps, 1);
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

describe('session facade: game-view code (#2088)', () => {
  function withView() {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    const log: string[] = [];
    const op = (name: string) => vi.fn(() => { log.push(name); return true; });
    const game = { newGame: op('newGame'), pauseGame: op('pauseGame'), resumeGame: op('resumeGame'), startOrRestart: op('startOrRestart'), startMatch: op('startMatch'),
      toMainMenu: op('toMainMenu'), showTournament: op('showTournament') } as unknown as SessionOps;
    let ready = false;
    const loads: { resolve(): void; reject(e: unknown): void }[] = [];
    const failed = vi.fn<(retry: () => void, repeated: boolean) => void>();
    const view = { ready: () => ready, load: () => new Promise<void>((resolve, reject) => { loads.push({ resolve: () => { ready = true; resolve(); }, reject }); }), failed };
    const waits: boolean[] = [];
    const facade = createSessionFacade({ app, deps: () => ({}) as never, navigation: () => ({ changed: () => {} }), game,
      rerollAfterQuit: () => {}, afterMainMenu: () => {}, startWait: on => { waits.push(on); }, view });
    return { app, facade, log, loads, failed, waits, setReady: (r: boolean) => { ready = r; } };
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  it.each(['newGame', 'startMatch', 'showTournament'] as const)('%s waits behind the start-wait layer until the game view arrived, then goes ahead', async name => {
    const f = withView();
    if (name === 'newGame') expect(f.facade.newGame()).toBe(false); else f.facade[name]();
    expect(f.log).toEqual([]);
    expect(f.waits).toEqual([true]);
    expect(f.facade.starting()).toBe(true);
    f.loads[0].resolve(); await settle();
    expect(f.log).toEqual([name]);
    expect(f.waits).toEqual([true, false]);
  });
  it('starts at once without the layer once the game view is there', () => {
    const f = withView(); f.setReady(true);
    expect(f.facade.newGame()).toBe(true);
    expect(f.waits).toEqual([]);
  });
  it('drops a waiting start that was cancelled or overtaken while the code loaded', async () => {
    const f = withView();
    f.facade.newGame(); f.facade.cancelStart();
    f.loads[0].resolve(); await settle();
    expect(f.log).toEqual([]);
    const g = withView();
    g.facade.startMatch(); g.app.session.mode = 'online';
    g.loads[0].resolve(); await settle();
    expect(g.log).toEqual([]);
  });
  it('a failed load takes the layer down and offers a retry; a failed retry says so', async () => {
    const f = withView();
    f.facade.startMatch();
    f.loads[0].reject(new Error('offline')); await settle();
    expect(f.waits).toEqual([true, false]);
    expect(f.failed).toHaveBeenCalledWith(expect.any(Function), false);
    f.failed.mock.calls[0][0]();
    expect(f.waits).toEqual([true, false, true]);
    f.loads[1].reject(new Error('gone')); await settle();
    expect(f.failed).toHaveBeenLastCalledWith(expect.any(Function), true);
    f.failed.mock.calls[1][0]();
    f.loads[2].resolve(); await settle();
    expect(f.log).toEqual(['startMatch']);
  });
});
