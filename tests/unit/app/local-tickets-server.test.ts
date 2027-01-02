import { memoryWorld } from '../../../packages/server/src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { ROUTES, MATCH_LOG_BYTES, MATCH_LOG_TICKS, routePath } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../../../packages/server/src/app';
import { testApp } from '../../../packages/server/test/test-app';
import { memoryLedgerStore } from '../../../packages/server/src/ledger';
import { DECLARED, authDeps, login, origin, type Account } from '../../../packages/server/test/match-http';
import { createAppState } from '../../../src/game/state';
import { gameOver, newGame, pauseGame, resumeGame, tickGame, type SessionDeps } from '../../../src/game/session';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { mathRng, seededRng } from '../../../src/sim/rng';
import { quantDrag } from '../../../src/sim/input-grid';
import { checksumMatch } from '../../../src/sim/checksum';
import { encodeInputBody } from '../../../src/storage/input-body';
import { createTicketClient } from '../../../src/app/online/match-ticket';
import { createAccountRequests } from '../../../src/app/account-request';
import { createLocalTickets } from '../../../src/app/local-tickets';
import { selectTeam } from '../../../src/game/team-match';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { TEAM } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import { padPlayer } from '../game/pad-player';

// #1346 slice 1 against the real match routes: a signed-in bot match takes a server ticket, plays on its seed and initial frame
// through the real session code, uploads its log at game over, and the server books one shadow ledger row.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
type App = Awaited<ReturnType<typeof buildApp>>;

const fetchVia = (app: App, a: Account): typeof fetch => (async (input: string | URL | Request, init: RequestInit = {}) => {
  const u = new URL(String(input));
  const res = await app.inject({
    method: (init.method ?? 'GET') as 'GET', url: u.pathname + u.search,
    headers: { ...(init.headers as Record<string, string>), cookie: a.cookie, origin },
    ...(init.body ? { payload: String(init.body) } : {}),
  });
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') headers.set(k, v);
  return new Response(res.statusCode === 204 ? null : res.body, { status: res.statusCode, headers });
}) as typeof fetch;

/** A human that follows the ball and jumps under it: a realistic log, not a run of idle frames. */
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};

describe('a signed-in bot match on a server ticket', () => {
  // #3066: a pause by a gamepad comes in the middle of a tick; the log must stay the match the server plays again.
  it.each(['no pause', 'the pause button of a gamepad', 'a lost gamepad', 'two against two (#3327)'] as const)('plays on the ticket, uploads its log at game over and the server books one ledger row: %s', async pause => {
    let now = 10_000_000;
    const ledger = memoryLedgerStore();
    const { store, auth: authStore } = memoryWorld(() => now, ledger);
    const auth = authDeps(authStore, () => now);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } } as AppDeps);
    closers.push(() => app.close());
    const a = await login(app, store, auth.token, 'solo');
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const doc = { key: 'profile:p1', body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now };
    const sel = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: [doc], accountRevision: 0, deviceRevision: read.json().device.revision, choice: 'local' }) });
    expect(sel.statusCode).toBe(200);
    const accountId = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json().accountId as string;

    const logs: string[] = [];
    const real = createTicketClient({ api: createAccountRequests({ origin: 'https://wobble-beach.gg', fetch: fetchVia(app, a), identity: () => ({ accountId, csrfToken: a.headers['x-csrf-token']! }), deviceToken: () => a.bearer }) });
    // A start mark lands before the match is played (#2706): the test clock moves only at game over.
    const marking: Promise<unknown>[] = [], client = { ...real, start: (id: string) => { const p = real.start(id); marking.push(p); return p; } };
    const tickets = createLocalTickets({ client, now: () => now, declared: () => DECLARED, account: () => accountId, log: { info: (l: string) => logs.push(l), warn: (l: string) => logs.push(l) } });

    const rng = seededRng(7), state = createAppState({ createFxState, rng }), s = state.session;
    s.mode = 'bot'; s.level = 1; s.streaks[1] = { cur: 0, best: 0 }; s.devs = ['wasd', 'arrows']; s.match.frame = 4321;
    const four = pause === 'two against two (#3327)';
    if (four) { installMoves(MOVES); installTeam(TEAM); selectTeam(s, [true, true, true, false], 1); }
    const ended: Parameters<SessionDeps['ticketEnded'] & {}>[0][] = [];
    const deps: SessionDeps = {
      rng, profileOf: () => null, burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, recordGiveUp: noop, saveStreak: noop,
      openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
      // The match took its length on the wall clock: a local log is bounded by the time since its ticket (#1497).
      ticketEnded: end => { now += Math.ceil(end.frames.length / 60 * 1000) + 1_000; ended.push(end); tickets.ended(end); },
    };
    const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false,
      blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
      hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
      buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
      onGameOver: winner => gameOver(state, winner, s.match.stats, deps), onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };

    // The first signed-in shadow match waits for its own ticket, just like a live match.
    const first = tickets.start(s, i => i === 0 ? 'p1' : null, () => false);
    expect(first.kind).toBe('wait');
    if (first.kind !== 'wait') throw new Error('expected ticket wait');
    s.match.frame = 5000;
    await first.until;
    const start = first.resume();
    expect(start.blocked).not.toBe(true);
    const grant = start.ticket;
    expect(grant).not.toBeNull();
    expect(grant).toMatchObject({ initialFrame: 4321 });
    newGame(state, { ...deps, ticket: grant });
    expect(s.match.frame).toBe(4321);
    await Promise.all(marking);
    expect(marking).toHaveLength(1);

    let ticks = 0;
    const player = padPlayer(state, () => pauseGame(state, deps));
    const mine = () => ({ ...idle, dragX: quantDrag(s.match.ball.x), jump: s.match.ball.y < 400, crouch: ticks % 90 < 20 });
    const controls = four ? () => [idle, idle, idle, mine()] as const : pause === 'no pause' ? () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y < 400 }, idle] as const : player.controls;
    const tick = () => tickGame(state, { rng: mathRng, controls, updateDecor: noop, sinks });
    while (ended.length === 0 && ticks < MATCH_LOG_TICKS) {
      if (pause !== 'no pause' && !four && ticks === 300) {
        if (pause === 'a lost gamepad') player.unplug(0); else player.start(true);
        tick();
        expect(s.match.phase).toBe('paused');
        player.plug(); player.start(false); player.closeMenu(); resumeGame(state, deps);
        while (s.resume) tick();   // the last of these ticks ends the countdown and plays
        ticks++;
      }
      tick(); ticks++;
    }
    expect(ended).toHaveLength(1);
    const end = ended[0]!;
    expect(end.id).toBe(grant!.id);
    expect(new Set(end.frames.map(f => f.length))).toEqual(new Set([four ? 4 : 2]));
    const bytes = Buffer.byteLength(encodeInputBody(end.frames));
    console.log(`local ticket log: ${end.frames.length} ticks (limit ${MATCH_LOG_TICKS}), ${bytes} bytes (limit ${MATCH_LOG_BYTES})`);
    expect(bytes).toBeLessThan(MATCH_LOG_BYTES); expect(end.frames.length).toBeLessThan(MATCH_LOG_TICKS);

    await expect.poll(async () => (await app.inject({ method: 'GET', url: routePath(ROUTES.matchStatus.path, { id: grant!.id }), headers: a.headers })).json(), { timeout: 2_000 }).toMatchObject({ status: 'settled', verdict: { status: 'accepted' } });
    expect(end.frames.length).toBe(ticks);
    expect(end.checksum).toBe(checksumMatch(s.match) >>> 0);
    await expect.poll(() => logs.filter(l => l.includes('settled')), { timeout: 2_000 }).toHaveLength(1);
    const entries = (await ledger.entries(accountId)).filter(e => e.source === 'match');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ profileId: 'p1', ticketId: grant!.id });
  }, 120_000);
});
