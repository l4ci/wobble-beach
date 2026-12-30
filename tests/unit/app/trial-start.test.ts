import { describe, expect, it, vi } from 'vitest';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { createSessionFacade, type SessionOps } from '../../../src/app/session-facade';
import { createFxState } from '../../../src/fx/state';
import { createMatchLifecycle } from '../../../src/app/match-lifecycle';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { onlineMatch } from '../../../src/game/online-match';
import { trialMatch } from '../../../src/game/playtest';
import type { Cosmetics } from '../../../src/net/protocol';
import { handChannel } from '../net/fake-channel';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

/** The start and the end of an admin's trial match (#3065): the session is a trial only while one is on court. */
const TRIAL = { typed: { ...MOVES_STANDARD, spikePower: 1.2 }, now: MOVES_STANDARD, plays: 'typed' } as const;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function setup(o: { ready?: boolean; open?: boolean } = {}) {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.mode = '2p'; s.match.phase = 'menu';
  let parts: Promise<void> | null = null;
  const played: (string | null)[] = [], shown: (string | null)[] = [], asked: (string | null)[] = [], pays = vi.fn();
  const go = () => { s.matchIdentity++; s.match.phase = 'serve'; played.push(trialMatch(s)?.plays ?? null); return true; };
  const game = { newGame: go, startMatch: go, startOrRestart: go, pauseGame() {}, resumeGame() { s.match.phase = 'serve'; },
    toMainMenu() { s.matchVariant = null; s.match.phase = 'menu'; } } as unknown as SessionOps;
  const loads: { resolve(): void; reject(e: unknown): void }[] = [], failed = vi.fn<(retry: () => void) => void>(), afterTrial = vi.fn();
  let ready = o.ready ?? true;
  const facade = createSessionFacade({ app, deps: () => ({ profileOf: () => null }) as never, navigation: () => ({ changed() {} }), game, rerollAfterQuit() {}, afterMainMenu() {}, afterTrial,
    view: { ready: () => ready, load: () => new Promise<void>((resolve, reject) => { loads.push({ resolve: () => { ready = true; resolve(); }, reject }); }), failed },
    skinParts: () => { asked.push(trialMatch(s)?.plays ?? null); return parts; },
    tickets: { start: () => { pays(); return { kind: 'now', ticket: null, unpaid: false }; } } as never,
    ...(o.open ? { openMatch: { entry: () => ({}), refused() {} } as never } : {}),
    matchStarted: () => { facade.trialChanged(); } });
  facade.watchTrial(t => { shown.push(t?.plays ?? null); });
  let loaded = () => {};
  const code = { promise: new Promise<void>(resolve => { loaded = resolve; }), resolve: () => { loaded(); } };
  let open = true;
  return { app, s, facade, played, shown, asked, pays, loads, failed, afterTrial, code, partsOf: (p: Promise<void> | null) => { parts = p; }, close: () => { open = false; },
    start: (trial: Parameters<typeof facade.startTrial>[0] = TRIAL, load: () => Promise<unknown> = () => Promise.resolve()) => facade.startTrial(trial, { load, wanted: () => open }) };
}
const untouched = (f: ReturnType<typeof setup>) => { expect(f.s.mode).toBe('2p'); expect(f.s.matchVariant).toBeNull(); expect(f.played).toEqual([]); expect(f.shown.filter(Boolean)).toEqual([]); };

describe('3065 the start of a trial', () => {
  it('plays the typed numbers without a ticket, and shows the bar at the real start', async () => {
    const f = setup();
    expect(await f.start()).toBe('started');
    expect(f.played).toEqual(['typed']); expect(f.shown).toEqual(['typed']); expect(f.asked).toEqual(['typed']);
    expect(f.pays).not.toHaveBeenCalled(); expect(f.facade.unpaid()).toBe(false);
  });
  it('a start that waits and is cancelled leaves mode and variant alone, and the next bot match is a normal one', async () => {
    const f = setup({ ready: false }), started = f.start(); await settle();
    expect(f.facade.starting()).toBe(true); untouched(f);
    f.facade.cancelStart();
    expect(await started).toBe('dropped');
    f.loads[0].resolve(); await settle(); untouched(f);
    f.s.mode = 'bot'; f.facade.startMatch();
    expect(f.played).toEqual([null]); expect(f.shown).toEqual([null]); expect(f.pays).toHaveBeenCalledOnce();
  });
  it('a start that fails leaves mode and variant alone; its retry starts the trial with the bar', async () => {
    const f = setup({ ready: false }), started = f.start(); await settle();
    f.loads[0].reject(new Error('offline'));
    expect(await started).toBe('dropped'); untouched(f);
    f.failed.mock.calls[0][0](); f.loads[1].resolve(); await settle();
    expect(f.played).toEqual(['typed']); expect(f.shown).toEqual(['typed']);
  });
  it('does nothing when the page was left while its code loaded', async () => {
    const f = setup(), started = f.start(TRIAL, () => f.code.promise);
    f.close(); f.code.resolve();
    expect(await started).toBe('dropped'); untouched(f);
  });
  it('does nothing when the page was left while the start waited', async () => {
    const f = setup({ ready: false }), started = f.start(); await settle();
    f.close(); f.loads[0].resolve();
    expect(await started).toBe('dropped'); untouched(f);
  });
  it('does nothing when another match started while its code loaded', async () => {
    const f = setup(), started = f.start(TRIAL, () => f.code.promise);
    f.facade.startMatch(); f.code.resolve();
    expect(await started).toBe('busy');
    expect(f.played).toEqual([null]); expect(f.s.mode).toBe('2p');
  });
  it('tells the page when its code does not load', async () => {
    const f = setup();
    await expect(f.start(TRIAL, () => Promise.reject(new Error('offline')))).rejects.toThrow('offline'); untouched(f);
  });
  it('is refused while a stored bot match is open', async () => {
    const f = setup({ open: true });
    expect(await f.start()).toBe('dropped'); untouched(f);
  });
  it('a double tap starts one match', async () => {
    const f = setup(), both = [f.start(), f.start()];
    expect(await Promise.all(both)).toEqual(['started', 'busy']); expect(f.played).toEqual(['typed']);
  });
});

describe('3065 a trial on court', () => {
  it('starts again with the other numbers, also from the pause, without another load', async () => {
    const f = setup(), load = vi.fn(() => Promise.reject(new Error('offline'))); await f.start();
    f.s.match.phase = 'paused';
    expect(await f.start({ ...TRIAL, plays: 'now' }, load)).toBe('started');
    expect(load).not.toHaveBeenCalled(); expect(f.played).toEqual(['typed', 'now']); expect(f.shown).toEqual(['typed', 'now']);
  });
  it('the other numbers start although the point went on while an outfit loaded', async () => {
    const f = setup(); await f.start();
    let arrived = () => {}; f.partsOf(new Promise(resolve => { arrived = resolve; }));
    const swap = f.start({ ...TRIAL, plays: 'now' });
    f.s.match.phase = 'play'; f.partsOf(null); arrived();
    expect(await swap).toBe('started'); expect(f.played).toEqual(['typed', 'now']); expect(f.shown).toEqual(['typed', 'now']);
  });
  it('a refused start names the match that is open, on court or paused', async () => {
    const f = setup();
    for (const phase of ['play', 'paused', 'over'] as const) { f.s.match.phase = phase; expect(await f.start()).toBe('busy'); }
    expect(f.played).toEqual([]);
  });
  it('leaving it hides the bar and opens the page', async () => {
    const f = setup(); await f.start(); f.facade.leaveTrial();
    expect(f.shown).toEqual(['typed', null]); expect(f.afterTrial).toHaveBeenCalledOnce();
  });
  it('the bar does nothing in a match that is no trial', async () => {
    const f = setup(); f.s.mode = 'online'; f.s.match.phase = 'play';
    expect(await f.start()).toBe('busy');
    f.facade.leaveTrial();
    expect(f.s.match.phase).toBe('play'); expect(f.s.mode).toBe('online'); expect(f.played).toEqual([]); expect(f.afterTrial).not.toHaveBeenCalled();
  });
  it('an online match that takes over hides the bar, and the bar can no longer touch it', async () => {
    const f = setup(), none = () => {}; await f.start();
    const lifecycle = createMatchLifecycle({ recordPlay: none, startQuests: none, visitStart: none, visitEnd: none, finish: none, rerollPicks: none, releasePointer: none,
      trial: () => trialMatch(f.s) !== null, askRating: () => {}, dropRating: () => {}, trialChanged: () => { f.facade.trialChanged(); } });
    const look = (name: string): Cosmetics => ({ name, color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
    onlineMatch(f.app).start({ side: 0, channel: handChannel(), build: 'b', now: () => 0, present: () => true, peerGone: () => false,
      result: { rules: { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } }, seed: 7, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [look('Hanna'), look('Gus')] } });
    lifecycle.started('online', 'new');
    expect(f.shown).toEqual(['typed', null]);
    expect(await f.start({ ...TRIAL, plays: 'now' })).toBe('busy'); f.facade.leaveTrial();
    expect(f.played).toEqual(['typed']); expect(f.s.mode).toBe('online'); expect(f.afterTrial).not.toHaveBeenCalled();
  });
});
