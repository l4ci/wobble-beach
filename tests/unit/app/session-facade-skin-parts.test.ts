import { createFxState } from '../../../src/fx/state';
import { expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSessionFacade, type SessionOps } from '../../../src/app/session-facade';
import type { Profile } from '../../../src/config/types';
import type { LocalTickets } from '../../../src/app/local-tickets';

// #2091, #2648: a fresh match waits for the parts of its two outfits like for a ticket.
type Extra = Partial<Pick<Parameters<typeof createSessionFacade>[0], 'tickets' | 'seatProfile'>>;
function setup(parts: () => Promise<void> | null, partsFailed?: (retry: () => void) => void, extra: Extra = {}) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const game = { newGame: vi.fn(() => true), pauseGame: vi.fn(), resumeGame: vi.fn(), startOrRestart: vi.fn(), startMatch: vi.fn(),
    toMainMenu: vi.fn(), showTournament: vi.fn() } as unknown as SessionOps;
  const startWait = vi.fn();
  const facade = createSessionFacade({ app, deps: () => ({ profileOf: () => null }) as never, navigation: () => ({ changed: vi.fn() }), game,
    rerollAfterQuit: () => {}, afterMainMenu: () => {}, startWait, skinParts: parts, ...(partsFailed ? { partsFailed } : {}), ...extra });
  return { app, game, facade, startWait };
}
const deferred = () => { let resolve!: () => void, reject!: (e: unknown) => void; const promise = new Promise<void>((y, n) => { resolve = y; reject = n; }); return { promise, resolve, reject }; };

it('starts at once when every part is loaded', () => {
  const f = setup(() => null);
  f.facade.startMatch();
  expect(f.game.startMatch).toHaveBeenCalledOnce();
  expect(f.startWait).not.toHaveBeenCalled();
});

it('holds a fresh start until the parts are loaded, and starts nothing twice meanwhile', async () => {
  let loaded = false;
  const load = deferred(), f = setup(() => (loaded ? null : load.promise));
  f.facade.startMatch();
  f.facade.startMatch();
  expect(f.game.startMatch).not.toHaveBeenCalled();
  expect(f.startWait).toHaveBeenCalledWith(true);
  loaded = true; load.resolve(); await load.promise; await Promise.resolve();
  expect(f.game.startMatch).toHaveBeenCalledOnce();
  expect(f.startWait).toHaveBeenLastCalledWith(false);
});

it('starts nothing when the load fails or the wait was cancelled', async () => {
  const failed = deferred(), f = setup(() => failed.promise);
  f.facade.startMatch();
  failed.reject(new Error('offline')); await failed.promise.catch(() => {}); await Promise.resolve();
  expect(f.game.startMatch).not.toHaveBeenCalled();
  expect(f.startWait).toHaveBeenLastCalledWith(false);
  const later = deferred(), g = setup(() => later.promise);
  g.facade.startMatch();
  g.facade.cancelStart();
  later.resolve(); await later.promise; await Promise.resolve();
  expect(g.game.startMatch).not.toHaveBeenCalled();
});

it('never waits to resume a paused match', () => {
  const f = setup(() => new Promise<void>(() => {}));
  f.app.session.match.phase = 'paused';
  f.facade.startMatch();
  expect(f.game.startMatch).toHaveBeenCalledOnce();
});

it('a failed load says so, and its retry starts the match once the parts are there', async () => {
  const failed = deferred(), retries: Array<() => void> = [];
  let parts: () => Promise<void> | null = () => failed.promise;
  const f = setup(() => parts(), retry => retries.push(retry));
  f.facade.startMatch();
  failed.reject(new Error('chunk gone')); await failed.promise.catch(() => {}); await Promise.resolve();
  expect(f.game.startMatch).not.toHaveBeenCalled();
  expect(retries).toHaveLength(1);
  parts = () => null;
  retries[0]();
  expect(f.game.startMatch).toHaveBeenCalledOnce();
});

const settled = () => new Promise<void>(resolve => { setTimeout(resolve, 0); });
const profile = (id: string) => ({ id }) as Profile;

it('an outfit that changed during the wait is waited for too', async () => {
  const first = deferred(), second = deferred();
  let pending: Promise<void> | null = first.promise;
  const f = setup(() => pending);
  f.facade.startMatch();
  pending = second.promise; first.resolve(); await settled();
  expect(f.game.startMatch).not.toHaveBeenCalled();
  expect(f.startWait).toHaveBeenLastCalledWith(true);
  pending = null; second.resolve(); await settled();
  expect(f.game.startMatch).toHaveBeenCalledOnce();
  expect(f.startWait).toHaveBeenLastCalledWith(false);
});

it('another profile on a seat during the wait discards the start, and its late retry starts nothing', async () => {
  const load = deferred();
  let seated = 'a', pending: Promise<void> | null = load.promise;
  const f = setup(() => pending, undefined, { seatProfile: side => (side === 0 ? profile(seated) : null) });
  f.facade.startMatch();
  seated = 'b'; pending = null; load.resolve(); await settled();
  expect(f.game.startMatch).not.toHaveBeenCalled();
  expect(f.startWait).toHaveBeenLastCalledWith(false);

  const failed = deferred(), retries: Array<() => void> = [];
  let parts: Promise<void> | null = failed.promise;
  const g = setup(() => parts, retry => retries.push(retry), { seatProfile: side => (side === 0 ? profile(seated) : null) });
  g.facade.startMatch();
  failed.reject(new Error('offline')); await settled();
  seated = 'c'; parts = null;
  retries[0]();
  expect(g.game.startMatch).not.toHaveBeenCalled();
});

it('an outfit that changed during the ticket wait is loaded before the ticket is taken; cancelling then gives the ticket back', async () => {
  for (const cancelled of [false, true]) {
    const ticket = deferred(), load = deferred();
    let pending: Promise<void> | null = null;
    const resume = vi.fn(() => ({ kind: 'now', ticket: null })), cancel = vi.fn(), start = vi.fn(() => ({ kind: 'wait', until: ticket.promise, resume, cancel }));
    const f = setup(() => pending, undefined, { tickets: { start } as unknown as LocalTickets });
    f.facade.startMatch();
    pending = load.promise; ticket.resolve(); await settled();
    expect(resume).not.toHaveBeenCalled();
    if (cancelled) f.facade.cancelStart();
    pending = null; load.resolve(); await settled();
    expect(f.game.startMatch).toHaveBeenCalledTimes(cancelled ? 0 : 1);
    expect(cancel).toHaveBeenCalledTimes(cancelled ? 1 : 0);
    expect(start).toHaveBeenCalledOnce();
  }
});

it('a finished tournament match goes to the bracket without a wait', () => {
  const f = setup(() => new Promise<void>(() => {}));
  f.app.session.mode = 'tournament'; f.app.session.match.phase = 'over';
  f.facade.startOrRestart();
  expect(f.game.startOrRestart).toHaveBeenCalledOnce();
});
