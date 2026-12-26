import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { MATCH_LOG_TICKS } from '@wobble/shared/protocol';
import type { EconomyReply } from '@wobble/shared/protocol';
import { DECLARED } from '../../../packages/server/test/match-http';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { tickGame, gameOver, type SessionDeps } from '../../../src/game/session';
import { createSessionFacade } from '../../../src/app/session-facade';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { mathRng, seededRng } from '../../../src/sim/rng';
import { quantDrag } from '../../../src/sim/input-grid';
import { createLocalTickets, SPARE_MAX_AGE_MS } from '../../../src/app/local-tickets';
import { createServerEconomy } from '../../../src/app/server-economy';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { economyApi, economyRig, fetchVia } from './economy-rig';

// #1540: with the economy live, a signed-in bot match that starts without a ticket pays nothing: the client keeps gold and XP
// (the award guard, economy-guard.test.ts) and the server books no row. On main the first match after loading and a start after a
// long menu stay had no ticket (AC-1: server gold 0 -> 0, xp 0 -> 0, no ledger row). These play whole matches through the real
// session facade and session code against the real server and read what the server booked.
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};

const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};

async function liveRig(opts: { economyLive: boolean } = { economyLive: true }) {
  const r = await economyRig(opts);
  const a = await r.account('live', 'p1');
  const logs: string[] = [];
  // The client's own economy read, as the wiring builds it (#1548): every economy GET it sends is counted.
  const reads: string[] = [];
  const base = fetchVia(r.app, a);
  const counted = ((input: string | URL | Request, init?: RequestInit) => {
    if (String(input).includes('/economy') && (init?.method ?? 'GET') === 'GET') reads.push(String(input));
    return base(input, init);
  }) as typeof fetch;
  let changed = 0;
  const { economy } = createServerEconomy({
    kv: memory(), api: economyApi(counted, a), online: () => true, newRequestId: () => 'req', client: r.client(a),
    session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }),
    now: r.now, schedule: () => undefined, changed: () => { changed++; }, notBooked: noop,
  });
  let issued = 0;
  const settled: string[] = [];
  const client = r.client(a), marking: Promise<unknown>[] = [];
  const tickets = createLocalTickets({
    // A start mark lands before the match is played (#2706): the test clock moves only at game over.
    client: { ...client, issue: async (...args) => { const reply = await client.issue(...args); issued++; return reply; }, start: id => { const p = client.start(id); marking.push(p); return p; } }, now: r.now, declared: () => DECLARED, account: () => a.id, log: { info: l => logs.push(l), warn: l => logs.push(l) },
    settled: id => { settled.push(id); economy.settled(id); },
  });
  const rng = seededRng(7), state = createAppState({ createFxState, rng }), s = state.session;
  s.mode = 'bot'; s.level = 1; s.streaks[1] = { cur: 0, best: 0 }; s.devs = ['wasd', 'arrows']; s.match.frame = 4321;
  const ended: string[] = [];
  let over = 0;
  const deps: SessionDeps = {
    rng, profileOf: () => null, burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, recordGiveUp: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    ticketEnded: end => { r.advance(Math.ceil(end.frames.length / 60 * 1000) + 1_000); ended.push(end.id); tickets.ended(end); },
  };
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: winner => { over++; gameOver(state, winner, s.match.stats, deps); }, onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
  const offline: number[] = [];
  const facade = createSessionFacade({
    app: state, deps: () => deps, navigation: () => ({ changed: noop }), game: G, rerollAfterQuit: noop, afterMainMenu: noop,
    tickets, seatProfile: i => (i === 0 ? { id: 'p1' } : null) as never, live: () => opts.economyLive, offlineStart: () => { offline.push(s.matchIdentity); },
  });
  /** Starts a match with `begin` (the facade: it may wait for its ticket), plays it to game over; returns the ticket ids whose logs went up. */
  async function play(begin: () => void): Promise<string[]> {
    const before = over, from = ended.length, identity = s.matchIdentity, issuedBefore = issued, settledBefore = settled.length;
    begin();
    await expect.poll(() => s.matchIdentity, { timeout: 2_000 }).toBe(identity + 1);
    await Promise.all(marking);
    for (let ticks = 0; over === before && ticks < MATCH_LOG_TICKS; ticks++) {
      tickGame(state, { rng: mathRng, controls: () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y < 400 }, idle], updateDecor: noop, sinks });
    }
    expect(over, 'the match reached game over').toBe(before + 1);
    await expect.poll(() => issued, { timeout: 2_000 }).toBeGreaterThan(issuedBefore);
    await expect.poll(() => settled.length, { timeout: 2_000 }).toBe(settledBefore + ended.length - from);
    return ended.slice(from);
  }
  /** What the server holds for p1: the numbers a live profile shows. */
  const view = async () => (await r.app.inject({ method: 'GET', url: r.economyUrl('p1'), headers: a.headers })).json() as EconomyReply;
  const matchRows = async () => (await r.ledgerRows(a)).filter(e => e.source === 'match');
  return { r, play, view, matchRows, s, facade, offline, economy, reads, changes: () => changed };
}

describe('#1540: a live, signed-in bot match plays on a server ticket', () => {
  it('the first match after loading waits for its ticket and the server pays it; so does the rematch', async () => {
    const t = await liveRig();
    const start = await t.view() as { live: true; gold: number; xp: number };
    expect(start).toMatchObject({ live: true, gold: 0, xp: 0 });

    const first = await t.play(() => t.facade.startMatch());
    expect(first, 'the log of the first match goes up').toHaveLength(1);
    expect(await t.matchRows()).toHaveLength(1);
    const afterFirst = await t.view() as { gold: number; xp: number };
    expect(afterFirst.gold).toBeGreaterThan(start.gold); expect(afterFirst.xp).toBeGreaterThan(start.xp);
    console.log(`#1540 first match after loading: server gold ${start.gold} -> ${afterFirst.gold}, xp ${start.xp} -> ${afterFirst.xp}, ledger match rows 1`);

    t.s.match.phase = 'over';
    expect(await t.play(() => t.facade.startOrRestart())).toHaveLength(1);
    expect(await t.matchRows()).toHaveLength(2);
    expect(t.offline, 'no no-reward message: every match had its ticket').toEqual([]);
  }, 120_000);

  it('a start more than SPARE_MAX_AGE_MS after the spare was fetched waits for a fresh ticket and is paid', async () => {
    const t = await liveRig();
    expect(await t.play(() => t.facade.startMatch())).toHaveLength(1);
    t.r.advance(SPARE_MAX_AGE_MS);   // a long stay on the game-over screen: the spare is stale
    t.s.match.phase = 'over';
    const before = await t.view() as { gold: number; xp: number };
    expect(await t.play(() => t.facade.startOrRestart())).toHaveLength(1);
    expect(await t.matchRows()).toHaveLength(2);
    const after = await t.view() as { gold: number; xp: number };
    expect(after.gold + after.xp).toBeGreaterThan(before.gold + before.xp);
    expect(t.offline).toEqual([]);
  }, 120_000);
});

// #1548: in production (2026-11-26, switch on) the main menu kept the old gold after a settled bot match until a reload: the
// server booked the row, but nothing read the economy again, so the cached view the menu, the profile button and the profile
// screen show (gold, XP and the level from it) stayed old. The online seat re-reads on its rating; the local upload did not.
describe('#1548: a settled live match updates the shown economy without a reload', () => {
  it('after a ticketed bot match settles, the shown gold and XP are the server balance, read once', async () => {
    const t = await liveRig();
    await t.economy.refresh('p1');   // the read at sign-in
    expect(t.economy.shown('p1')).toMatchObject({ gold: 0, xp: 0 });
    const readsBefore = t.reads.length, changesBefore = t.changes();

    expect(await t.play(() => t.facade.startMatch())).toHaveLength(1);
    const server = await t.view() as { gold: number; xp: number };
    expect(server.gold).toBeGreaterThan(0);
    await expect.poll(() => t.economy.shown('p1'), { timeout: 2_000 }).toMatchObject({ gold: server.gold, xp: server.xp });
    expect(t.changes(), 'the screens that show the numbers re-render').toBeGreaterThan(changesBefore);
    expect(t.reads.length - readsBefore, 'one economy read per settled match (AC-4)').toBe(1);
    console.log(`#1548 shown after settle: gold 0 -> ${t.economy.shown('p1')!.gold}, xp 0 -> ${t.economy.shown('p1')!.xp}; economy reads per match ${t.reads.length - readsBefore}`);
  }, 120_000);

  it('with the switch off, a settled match reads nothing and shows no server number', async () => {
    const t = await liveRig({ economyLive: false });
    await t.economy.refresh('p1');   // the read at sign-in answers `live: false`
    const readsBefore = t.reads.length;
    // Signed-in shadow matches also wait for verification, without showing server economy balances.
    expect(await t.play(() => t.facade.startMatch())).toHaveLength(1);
    t.s.match.phase = 'over';
    expect(await t.play(() => t.facade.startOrRestart())).toHaveLength(1);
    expect(await t.matchRows(), 'the shadow ledger booked the first match and rematch').toHaveLength(2);
    expect(t.offline).toEqual([]);
    expect(t.economy.shown('p1')).toBeNull();
    expect(t.reads.length - readsBefore).toBe(0);
  }, 120_000);
});
