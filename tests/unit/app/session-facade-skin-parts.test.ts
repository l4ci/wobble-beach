import { createFxState } from '../../../src/fx/state';
import { expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createSessionFacade, type SessionOps } from '../../../src/app/session-facade';

// #2091: a fresh match may draw any skin part (random bot looks); it waits for their load like for a ticket.
function setup(parts: () => Promise<void> | null, partsFailed?: (retry: () => void) => void) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const game = { newGame: vi.fn(() => true), pauseGame: vi.fn(), resumeGame: vi.fn(), startOrRestart: vi.fn(), startMatch: vi.fn(),
    toMainMenu: vi.fn(), showTournament: vi.fn() } as unknown as SessionOps;
  const startWait = vi.fn();
  const facade = createSessionFacade({ app, deps: () => ({}) as never, navigation: () => ({ changed: vi.fn() }), game,
    rerollAfterQuit: () => {}, afterMainMenu: () => {}, startWait, skinParts: parts, ...(partsFailed ? { partsFailed } : {}) });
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
  const load = deferred(), f = setup(() => load.promise);
  f.facade.startMatch();
  f.facade.startMatch();
  expect(f.game.startMatch).not.toHaveBeenCalled();
  expect(f.startWait).toHaveBeenCalledWith(true);
  load.resolve(); await load.promise; await Promise.resolve();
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
