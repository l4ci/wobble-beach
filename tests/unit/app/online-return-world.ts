import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { TEAM } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import type { TicketClient } from '../../../src/app/online/match-ticket';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { createTournamentRooms, type TourConn } from '../../../packages/server/src/tournament-rooms';
import { decodeChallengeRules, encodeChallengeRules, weeklyEventAt, type TourServerMsg } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import { inMatch } from '../../../src/game/in-match';
import { installOnlineKit } from '../../../src/game/online-match';
import { createPauseControl } from '../../../src/game/online-control';
import { createLockstep } from '../../../src/net/lockstep';
import { createRunner } from '../../../src/net/runner';
import { switchChannel } from '../../../src/net/switch-channel';
import type { TourSocket } from '../../../src/net/tournament-room';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/config/types';
import { createOnlineService, type OnlineService } from '../../../src/app/online-service';
import { createOnlineTournament, type OnlineTournament } from '../../../src/app/online-tournament';
import { cupLog, cupPlay } from '../../../src/app/wire/online-tournament';
import { createOnlineReturns, type OnlineReturns, type OnlineReturnsDeps } from '../../../src/app/online/return';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { Signaling } from '../../../src/net/signaling';
import { connectPeer } from '../../../src/net/webrtc';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { Net, netPeerConnection, type Side } from './online-net';

/** Two devices over the real services, transport and rooms; a page of a device can end without a word and another one can open. */
export const RULES = { mode: 'online' as const, turbo: true, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT, on: true, points: 5 } };
export const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const TICK = 1000 / 60;

export interface Device { /** Crouches from now on (#2982). */ low?: boolean; /** Loads the moves of a playtest (#2982). */ moves?: () => Promise<unknown>; /** The ticket routes, for a signed-in player (#3000). */ tickets?: TicketClient; side: Side; kv: Map<string, string>; key: RTCCertificate | null; locked: Page | null; storeWorks: boolean; /** The win streak that the running match holds back; undefined: no profile plays. */ held?: number; /** How far the clock of the device was moved (ms). */ clock?: number; /** What the server says about a ticket; undefined: no account. */ ticketEnd?: OnlineReturnsDeps['result'] }
export interface Page { app: AppState; svc: OnlineService; returns: OnlineReturns; alive: boolean; hide(): void; tick(): void; opened: boolean[]; build: string; cup: OnlineTournament | null }

/** Builds the tournament of a page in another way than the plain client. */
export type Wire = (page: Page, connect: () => TourSocket) => OnlineTournament;
function open(net: Net, dev: Device, seed: number, build = 'b', halls: Halls | null = null, wire?: Wire): Page {
  const app = createAppState({ createFxState, rng: seededRng(seed) }), opened: boolean[] = [];
  let hide = (): void => {}, sampled = 0;
  const sinks = new Proxy({ hud: app.session.hud, faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5, blobColor: () => '#fff', nameOf: () => '' } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => undefined) }) as unknown as EffectSinks;
  const deps: TickDeps = { rng: seededRng(5), updateDecor() {}, sinks, controls: () => { const right = (sampled++ + seed * 7) % 90 < 45; return [{ ...IDLE, right, left: !right, axis: right ? 1 : -1, jump: sampled % 70 === 0, jumpPressed: sampled % 70 === 0, ...(dev.low ? { crouch: true } : {}) }, IDLE]; } };
  if (dev.held !== undefined) { app.session.profile = { id: 'p' } as Profile; app.session.stats = { p: { ...newProfileStats(), rewardStreak: 0 } }; }   // the store holds the streak as lost while the match runs
  const cert = { print: dev.side === 'host' ? `01:${seed}` : `02:${seed}` } as unknown as RTCCertificate;
  let own = cert;
  const page: Page = { app, opened, build, alive: true, svc: null!, returns: null!, cup: null, hide: () => hide(), tick: () => { if (page.alive) { tickGame(app, deps); page.cup?.update(); } } };
  const silent: Signaling = { send() {}, onMessage: () => () => {}, onClose: () => () => {}, onOpen: () => () => {}, close() {} } as unknown as Signaling;
  page.returns = createOnlineReturns({
    app, build: () => page.build, wallNow: () => Date.now() + (dev.clock ?? 0), account: () => null, heldStreak: () => dev.held ?? null, onHide: run => { hide = run; }, changed() {},
    kv: { get: k => dev.kv.get(k) ?? null, set: (k, v) => { if (page.alive) dev.kv.set(k, v); }, remove: k => { if (page.alive) dev.kv.delete(k); } },
    keys: { put: c => { if (dev.storeWorks) dev.key = c; return Promise.resolve(dev.storeWorks); }, get: () => Promise.resolve(dev.key), drop: () => { if (page.alive) dev.key = null; } },
    lock: { take: () => { if (dev.locked) return Promise.resolve(null); dev.locked = page; return Promise.resolve(() => { if (dev.locked === page) dev.locked = null; }); }, free: () => Promise.resolve(!dev.locked) },
    certificate: () => Promise.resolve(own), adopt: c => { own = c; }, comeBack: x => page.svc.comeBack(x), cancel: () => { page.svc.leave(); }, cup: () => page.cup, result: dev.ticketEnd,
  });
  page.svc = createOnlineService({
    app, signalUrl: 'ws://x', playtestCode: () => dev.moves?.() ?? Promise.resolve(installMoves(MOVES)), teamCode: () => { installMoves(MOVES); installTeam(TEAM); return Promise.resolve(); }, ...(dev.tickets ? { tickets: dev.tickets } : {}), build: () => page.build, now: () => Date.now(), rng: seededRng(seed + 1), openMatch: resumed => { opened.push(resumed); }, changed() {}, download() {}, startBot() {}, notify() {}, returns: () => page.returns,
    net: { connectSignaling: () => (page.alive ? net.connectSignaling(dev.side) : silent), connectPeer, certificate: () => Promise.resolve(own) },
  });
  if (halls) page.cup = wire ? wire(page, halls.connect(page, dev.side)) : halls.open(page, dev.side);
  return page;
}

/** The tournament server with a room of four; the two devices meet in the first semi-final, the other two players only wait. */
type Halls = ReturnType<typeof createHalls>;
function createHalls(net: Net) {
  const rooms = createTournamentRooms({
    now: () => Date.now(), randomInt: max => max - 1, verify: () => Promise.resolve(null),
    reserve: () => { const got = net.rooms.reserveChallenge(['a', 'b']); return 'error' in got ? got : { code: got.code, hostSeat: got.hostSeat, guestSeat: got.guestSeat }; },
  });
  const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
  const conns = new Map<Page, TourConn>();
  let token = '';
  const extra = (name: string): void => { rooms.join({ send() {}, close() {} }, { account: null, device: null, address: name }, look(name), token); };
  const connect = (page: Page, side: Side) => (): TourSocket => {
    let heard: (m: TourServerMsg) => void = () => {};
    const conn: TourConn = { send: m => { const copy = structuredClone(m); if (m.t === 'joined') token = m.token; if (page.alive) queueMicrotask(() => { if (page.alive) heard(copy); }); }, close() {} };
    conns.set(page, conn);
    return {
      send: m => {
        if (!page.alive) return;
        const who = { account: null, device: null, address: side };   // guests: only the seat names the player
        if (m.t === 'create') rooms.create(conn, who, m.look, { places: m.places, rules: m.rules });
        else if (m.t === 'join') rooms.join(conn, who, m.look, m.room, m.seat);
        else rooms.receive(conn, m);
      },
      onOpen: cb => { queueMicrotask(cb); }, onMessage: cb => { heard = cb; }, onClose() {}, close: () => { rooms.lost(conn); },
    };
  };
  return {
    rooms, conns, extra, connect, room: () => token,
    /** The tournament side of a page; the place it holds is the tab's, so a new tab knows none. */
    open(page: Page, side: Side): OnlineTournament {
      const seats = new Map<string, string>();
      const cup = createOnlineTournament({
        now: () => Date.now(), later: (run, ms) => setTimeout(run, ms), cancel: t => { clearTimeout(t as ReturnType<typeof setTimeout>); },
        pass: () => Promise.resolve('pass'), connect: connect(page, side), paid() {}, look: () => look(side), seats: { get: t => seats.get(t) ?? null, set: (t, v) => { if (v) seats.set(t, v); else seats.delete(t); } },
        encodeRules: encodeChallengeRules, decodeRules: decodeChallengeRules, mayOpen: () => false, changed() {}, show() {}, watch() {},
        match: {
          taken: () => inMatch(page.app), state: () => cupPlay(page.app), log: () => cupLog(page.app), quit: () => { page.svc.leave(); },
          play: ({ rules, pays, ...room }) => { page.svc.challenge({ ...room, bracket: pays ? 'paid' : 'unpaid', rules: { ...rules, mode: 'online' } }); },
        },
      });
      return cup;
    },
  };
}

/** `code`: a room with a code; `event`: a room of the weekly event; `cup`: the first match of a tournament between devices. */
export async function world(guest: Pick<Device, 'held' | 'ticketEnd'> = {}, kind: 'code' | 'event' | 'cup' = 'code', rules: RuleInputs = RULES) {
  const net = new Net();
  vi.stubGlobal('RTCPeerConnection', netPeerConnection(net));
  const devs: Record<Side, Device> = { host: { side: 'host', kv: new Map(), key: null, locked: null, storeWorks: true }, guest: { side: 'guest', kv: new Map(), key: null, locked: null, storeWorks: true, ...guest } };
  const halls = kind === 'cup' ? createHalls(net) : null;
  const pages: Record<Side, Page> = { host: open(net, devs.host, 1, 'b', halls), guest: open(net, devs.guest, 11, 'b', halls) };
  const run = async (ms: number, step = TICK) => { for (let t = 0; t < ms; t += step) { await vi.advanceTimersByTimeAsync(step); await digested(); pages.host.tick(); pages.guest.tick(); halls?.rooms.sweep(); } };
  const until = async (done: () => boolean, ms = 120_000) => { for (let t = 0; t < ms && !done(); t += TICK) await run(1); expect(done()).toBe(true); };
  if (halls) {
    const { custom, turbo, setsMode } = RULES;
    pages.host.cup!.create({ places: 4, rules: { custom, turbo, setsMode } });
    await run(50); halls.extra('Cem'); halls.extra('Dan');
    pages.guest.cup!.join(halls.room()); await run(50);   // the first semi-final is the first player against the last
    pages.host.cup!.start(); await run(50);
    for (const s of ['host', 'guest'] as const) pages[s].cup!.ready(0);
    await run(1_500);
  } else {
    pages.host.svc.host(rules, kind === 'event' ? weeklyEventAt(Date.now()) : undefined);
    await run(100);
    pages.guest.svc.join(pages.host.app.session.online.conn.code);
    await run(1_000);
    pages.host.svc.start();
    await run(300);
  }
  const o = (s: Side) => pages[s].app.session.online;
  expect([o('host').phase, o('guest').phase]).toEqual(['playing', 'playing']);
  /** The tab closes (the page still hears of it) or the browser crashes (it does not). */
  const close = (s: Side, how: 'close' | 'crash') => {
    if (how === 'close') pages[s].hide();
    pages[s].alive = false;
    if (devs[s].locked === pages[s]) devs[s].locked = null;
    net.killSocket(s);
    net.pair![s].close();
    const conn = halls?.conns.get(pages[s]);
    if (conn) halls!.rooms.lost(conn);
  };
  let seed = 100;
  const reopen = async (s: Side, build = 'b', wire?: Wire) => { const p = open(net, devs[s], seed += 10, build, halls, wire); pages[s] = p; await p.returns.look(); return p; };
  const playing = () => o('host').phase === 'playing' && o('guest').phase === 'playing' && o('host').reconnectSince === null && o('guest').reconnectSince === null;
  const other = (s: Side): Side => (s === 'host' ? 'guest' : 'host');
  const score = (s: Side) => pages[s].app.session.match.score;
  return { net, devs, pages, halls, run, until, o, close, reopen, playing, other, score };
}

/** How long the next page needs to play the past again (ms). */
export const slowReplay = { ms: 0 };
installOnlineKit({
  createLockstep, createPauseControl, switchChannel,
  createRunner: ports => { const r = createRunner(ports), replay = r.replayPast.bind(r); r.replayPast = n => { replay(n); vi.setSystemTime(Date.now() + slowReplay.ms); slowReplay.ms = 0; }; return r; },
});

/** The digests of the match chain run on real threads: the test clock waits for them, or a busy machine lets the waiting time run out first (#2964). */
const realTurn = globalThis.setImmediate, digest = crypto.subtle.digest.bind(crypto.subtle);
let digesting = 0;
async function digested(): Promise<void> { while (digesting > 0) await new Promise<void>(done => { realTurn(done); }); }
beforeEach(() => {
  digesting = 0;
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => { digesting++; try { return await digest(...args); } finally { digesting--; } });
});
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); vi.spyOn(console, 'info').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
