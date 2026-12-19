import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createSessionFacade } from '../../../src/app/session-facade';
import { createOpenMatches } from '../../../src/app/open-match';
import { createOpenMatchStore, OPEN_MATCH_LIFE_MS, readOpenMatches } from '../../../src/storage/open-match';
import { KEYS } from '../../../src/storage/keys';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { quantDrag } from '../../../src/sim/input-grid';
import { mathRng, seededRng } from '../../../src/sim/rng';
import { checksumMatch } from '../../../src/sim/checksum';

const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};
const settle = () => new Promise<void>(r => setTimeout(r, 5));
const PROFILE = { id: 'p1', name: 'Ann', skin: { id: 's', parts: [] }, color: 'Orange', country: 'DE' } as never;

function memoryKv(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); }, keys: () => [...map.keys()] };
}

/** One page of the app: a session, its facade and the open-match service on a shared storage. */
function page(kv: KeyValueStore, clock: { now: number }) {
  const rng = seededRng(31), app = createAppState({ createFxState, rng }), s = app.session;
  s.streaks[1] = { cur: 0, best: 0 }; s.mode = 'bot'; s.level = 1;
  s.custom.on = true; s.custom.points = 2; s.custom.sets = 1; s.custom.deuce = false;
  const open = createOpenMatches({ kv, now: () => clock.now, profileId: () => 'p1', tickets: { takenOf: () => null } });
  const calls = { given: 0, settled: 0, refused: 0, unusable: 0, afterGiveUp: 0, started: [] as string[], menus: [] as string[] };
  const deps: G.SessionDeps = { rng, profileOf: () => PROFILE, burstConfetti: noop, buzz: noop, tourRecord: noop,
    recordProfileGame: () => { calls.settled++; }, recordGiveUp: () => { calls.given++; }, saveStreak: noop,
    openMenu: kind => { calls.menus.push(kind); }, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    replay: { meta: () => ({ id: 'replay-1', createdAt: 1, build: 'test' }), save: noop }, openMatch: open.sink };
  const facade = createSessionFacade({ app, deps: () => deps, navigation: () => ({ changed: noop }), game: G, rerollAfterQuit: noop, afterMainMenu: noop,
    afterGiveUp: () => { calls.afterGiveUp++; }, matchStarted: (_m, how) => { calls.started.push(how); },
    openMatch: { entry: open.entry, now: () => clock.now, close: open.close, markUnpaid: open.markUnpaid, refused: () => { calls.refused++; }, unusable: () => { calls.unusable++; } } });
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop, onGameOver: w => G.gameOver(app, w, s.match.stats, deps), onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
  const controls = () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y > 300 }, idle] as const;
  const tick = (n = 1) => { for (let i = 0; i < n && s.match.phase !== 'over'; i++) G.tickGame(app, { rng: mathRng, controls, updateDecor: noop, sinks, openMatch: deps.openMatch }); };
  const untilPoint = () => { for (let i = 0; i < 100_000 && s.match.score[0] + s.match.score[1] === 0; i++) tick(); };
  return { app, s, open, facade, calls, tick, untilPoint, deps };
}

async function started(kv = memoryKv(), clock = { now: 1_000_000 }) {
  const a = page(kv, clock);
  expect(a.facade.newGame()).toBe(true);
  a.untilPoint(); a.tick(40); a.facade.pauseGame();
  return { kv, clock, a };
}

describe('the open bot match across a reload (#2407)', () => {
  it('keeps the started match for the profile with the stored limit', async () => {
    const { a, clock } = await started();
    const view = a.open.view()!;
    expect(view.state).toBe('open');
    expect(view.opponent).toBe(G.nameOf(a.app, 1));
    expect(view.expiresAt).toBe(clock.now + OPEN_MATCH_LIFE_MS);
    expect(view.sets[0] + view.sets[1] + view.score[0] + view.score[1]).toBeGreaterThan(0);
  });

  it('continues on the pause screen at the stored tick and ends like a match without a break', async () => {
    const { kv, clock, a } = await started();
    const stored = a.s.match, atCut = checksumMatch({ ...stored, phase: a.s.pausedFrom! });
    const b = page(kv, clock);
    b.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('paused');
    expect(b.calls.menus).toEqual(['pause']);
    expect(checksumMatch({ ...b.s.match, phase: b.s.pausedFrom! })).toBe(atCut);
    expect(b.calls.started).toEqual(['resume']);
    b.facade.resumeGame();
    for (let i = 0; i < 100_000 && b.s.match.phase !== 'over'; i++) b.tick();
    expect(b.s.match.phase).toBe('over');
    expect(b.calls.settled).toBe(1);
    expect(b.open.entry()).toBeNull();
    // the same match without the break
    const whole = page(memoryKv(), clock);
    whole.facade.newGame();
    for (let i = 0; i < 100_000 && whole.s.match.phase !== 'over'; i++) whole.tick();
    expect(checksumMatch(b.s.match)).toBe(checksumMatch(whole.s.match));
  });

  it('refuses a free bot start while a match is open and says why', async () => {
    const { kv, clock } = await started();
    const b = page(kv, clock);
    expect(b.facade.newGame()).toBe(false);
    expect(b.calls.refused).toBe(1);
    expect(b.s.match.phase).toBe('menu');
    expect(b.facade.openClosesStart()).toBe(true);
    // tournaments and two players on one device stay free
    b.s.mode = '2p'; b.s.devs = ['wasd', 'arrows'];
    expect(b.facade.newGame()).toBe(true);
  });

  it('gives the match up from the notice: a result with the score it had, once, and the entry is gone', async () => {
    const { kv, clock } = await started();
    const b = page(kv, clock);
    b.facade.giveUpOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('over');
    expect(b.s.giveUp).toEqual({ giver: 0 });
    expect(b.calls.given).toBe(1);
    expect(b.calls.afterGiveUp).toBe(1);
    expect(b.open.entry()).toBeNull();
    b.facade.giveUpOpenMatch();
    await settle();
    expect(b.calls.given).toBe(1);
    expect(b.facade.newGame()).toBe(true);
  });

  it('ends a match past its limit as a give-up when the player takes the result', async () => {
    const { kv, clock } = await started();
    clock.now += OPEN_MATCH_LIFE_MS + 1;
    const b = page(kv, clock);
    expect(b.open.view()!.state).toBe('expired');
    b.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('over');
    expect(b.calls.given).toBe(1);
    expect(b.calls.settled).toBe(0);
    expect(b.open.entry()).toBeNull();
  });

  it('closes a match that does not rebuild, with a message and no result', async () => {
    const { kv, clock } = await started();
    const store = createOpenMatchStore(kv), m = store.get('p1')!;
    store.put({ ...m, replay: { ...m.replay, finalChecksum: (m.replay.finalChecksum + 1) >>> 0 } });
    const b = page(kv, clock);
    b.facade.continueOpenMatch();
    await settle();
    expect(b.calls.unusable).toBe(1);
    expect(b.open.entry()).toBeNull();
    expect(b.s.match.phase).toBe('menu');
    expect(b.calls.given).toBe(0);
  });

  it('keeps each profile its own match and drops it with the profile', async () => {
    const { kv, clock, a } = await started();
    const other = createOpenMatches({ kv, now: () => clock.now, profileId: () => 'p2', tickets: { takenOf: () => null } });
    expect(other.view()).toBeNull();
    other.dropProfile('p1');
    expect(a.open.view()).toBeNull();
  });

  it('abandons the match as before when the player leaves a running one for the main menu, and closes it on a give-up before the first point', async () => {
    const clock = { now: 5 }, kv = memoryKv(), a = page(kv, clock);
    a.facade.newGame(); a.tick(30);
    a.facade.toMainMenu();
    expect(a.open.entry()).toBeNull();
    const b = page(kv, clock);
    b.facade.newGame(); b.tick(30); b.facade.pauseGame();
    expect(b.open.entry()).not.toBeNull();
    b.facade.giveUp();
    expect(b.open.entry()).toBeNull();
    expect(b.calls.given).toBe(0);
  });

  it('sweeps damaged records and matches of another sim version at boot, for the player to be told', async () => {
    const { kv, a } = await started();
    const m = readOpenMatches(kv)[0]!;
    kv.map.set(KEYS.openMatch, JSON.stringify({ version: 1, entries: [{ ...m, profileId: 'old', replay: { ...m.replay, rules: { ...m.replay.rules, simVersion: 5 } } }, { ...m, profileId: 'broken', startedAt: -1 }, m] }));
    expect(a.open.sweep()).toEqual({ damaged: 1, unusable: 1 });
    expect(readOpenMatches(kv).map(e => e.profileId)).toEqual(['p1']);
    expect(a.open.sweep()).toEqual({ damaged: 0, unusable: 0 });
  });
});
