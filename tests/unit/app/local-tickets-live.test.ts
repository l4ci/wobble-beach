import { describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { MATCH_LOG_TICKS } from '@wobble/shared/protocol';
import type { EconomyReply } from '@wobble/shared/protocol';
import { DECLARED } from '../../../packages/server/test/match-http';
import { createAppState } from '../../../src/game/state';
import { newGame, ruleInputs, tickGame, gameOver, type SessionDeps, type MatchTicketGrant } from '../../../src/game/session';
import { effectiveBotLevel } from '../../../src/game/weekly-event';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { mathRng, seededRng } from '../../../src/sim/rng';
import { quantDrag } from '../../../src/sim/input-grid';
import { createLocalTickets, SPARE_MAX_AGE_MS } from '../../../src/app/local-tickets';
import { economyRig } from './economy-rig';

// #1540 AC-1: with the economy live, what does a signed-in bot match that starts without a ticket pay? The client side is
// fixed by the award guard (economy-guard.test.ts: a live profile's settlement keeps gold and XP as they were). This file
// plays the match through the real session code against the real server and reads what the server booked.
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const noop = () => {};

async function liveRig() {
  const r = await economyRig({ economyLive: true });
  const a = await r.account('live', 'p1');
  const logs: string[] = [];
  const tickets = createLocalTickets({ client: r.client(a), now: r.now, declared: () => DECLARED, account: () => a.id, log: { info: l => logs.push(l), warn: l => logs.push(l) } });
  const rng = seededRng(7), state = createAppState({ createFxState, rng }), s = state.session;
  s.mode = 'bot'; s.level = 1; s.streaks[1] = { cur: 0, best: 0 }; s.devs = ['wasd', 'arrows']; s.match.frame = 4321;
  const ended: string[] = [];
  let over = 0;
  const deps: SessionDeps = {
    rng, profileOf: () => null, burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, saveStreak: noop,
    openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    ticketEnded: end => { r.advance(Math.ceil(end.frames.length / 60 * 1000) + 1_000); ended.push(end.id); tickets.ended(end); },
  };
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0,
    blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
    onGameOver: winner => { over++; gameOver(state, winner, s.match.stats, deps); }, onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
  const req = () => ({ mode: 'bot' as const, rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profiles: ['p1', null] as [string, null] });
  /** Plays one whole match on `ticket` (null: no ticket) to game over; returns the ticket ids whose logs went up. */
  async function play(ticket: MatchTicketGrant | null): Promise<string[]> {
    const before = over, from = ended.length;
    newGame(state, ticket ? { ...deps, ticket } : deps);
    for (let ticks = 0; over === before && ticks < MATCH_LOG_TICKS; ticks++) {
      tickGame(state, { rng: mathRng, controls: () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y < 400 }, idle], updateDecor: noop, sinks });
    }
    expect(over, 'the match reached game over').toBe(before + 1);
    await tickets.flush();
    return ended.slice(from);
  }
  /** What the server holds for p1: the numbers a live profile shows. */
  const view = async () => (await r.app.inject({ method: 'GET', url: r.economyUrl('p1'), headers: a.headers })).json() as EconomyReply;
  const matchRows = async () => (await r.ledgerRows(a)).filter(e => e.source === 'match');
  return { r, tickets, req, play, view, matchRows, s };
}

describe('#1540 AC-1: a live, signed-in bot match without a ticket', () => {
  it('the first match after loading has no ticket: the server books nothing, gold and XP stay; the rematch on the spare pays', async () => {
    const t = await liveRig();
    const start = await t.view();
    expect(start).toMatchObject({ live: true });

    // First start after loading: no spare yet. take() asks for the rematch's ticket in the background and returns null.
    expect(t.tickets.take(t.req())).toBeNull();
    expect(await t.play(null), 'no log goes up without a ticket').toEqual([]);
    expect(await t.matchRows(), 'no ledger row for the ticketless match').toHaveLength(0);
    const afterFirst = await t.view();
    expect(afterFirst).toEqual(start);
    console.log(`#1540 first match (no ticket): server gold ${(start as { gold: number }).gold} -> ${(afterFirst as { gold: number }).gold}, xp ${(start as { xp: number }).xp} -> ${(afterFirst as { xp: number }).xp}, ledger match rows 0`);

    // The rematch takes the spare the first start fetched: same pipeline, and the server pays.
    const grant = t.tickets.take(t.req());
    expect(grant).not.toBeNull();
    expect(await t.play(grant)).toEqual([grant!.id]);
    expect(await t.matchRows()).toHaveLength(1);
    const afterSecond = await t.view() as { gold: number; xp: number };
    expect(afterSecond.gold + afterSecond.xp).toBeGreaterThan((start as { gold: number; xp: number }).gold + (start as { gold: number; xp: number }).xp);
    console.log(`#1540 rematch (spare ticket): server gold ${(afterFirst as { gold: number }).gold} -> ${afterSecond.gold}, xp ${(afterFirst as { xp: number }).xp} -> ${afterSecond.xp}, ledger match rows 1`);
  }, 120_000);

  it('a start more than SPARE_MAX_AGE_MS after the spare was fetched has no ticket and books nothing', async () => {
    const t = await liveRig();
    expect(t.tickets.take(t.req())).toBeNull();
    await t.tickets.flush();   // the spare is at hand now
    const start = await t.view();
    t.r.advance(SPARE_MAX_AGE_MS);   // a long stay on the menu
    expect(t.tickets.take(t.req()), 'the stale spare is not used').toBeNull();
    expect(await t.play(null)).toEqual([]);
    expect(await t.matchRows()).toHaveLength(0);
    expect(await t.view()).toEqual(start);
  }, 120_000);
});
