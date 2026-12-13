import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket, TournamentBracket } from '@wobble/shared/protocol';
import { createLocalTickets, LOCAL_TICKET_DEADLINE_MS, SPARE_MAX_AGE_MS, type LocalTicketRequest, type StartSnapshot } from '../../../src/app/local-tickets';
import type { Reply, SeatTimers, TicketClient } from '../../../src/app/online/match-ticket';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { failure } from './ticket-reply';

/**
 * The start-time ticket rules (#1540, #1604) at the `LocalTickets` seam: what a start does about its ticket, from a session
 * snapshot alone. The facade's own part (the wait layer, the session-key guard, cancelling) is tested in local-tickets.test.ts.
 */

const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-24', weekly: '2026-11-23' } };
const BOT: LocalTicketRequest = { mode: 'bot', rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, level: 2, initialFrame: 777, profiles: ['p0', null] };
const TOUR: LocalTicketRequest = { ...BOT, mode: 'tournament', rules: { ...BOT.rules, mode: 'tournament' }, profiles: ['p0', 'p1'], bracketId: 'br-1' };
const ticketFor = (req: LocalTicketRequest, id = 't1'): MatchTicket => ({ id, side: 0, mode: req.mode, seed: 424242, initialFrame: req.initialFrame, version: CANONICAL_VERSION, expiresAt: 1,
  declared: DECLARED, rules: { mode: req.mode, turbo: req.rules.turbo, setsMode: req.rules.setsMode, level: req.level, custom: { ...req.rules.custom }, ...(req.personality ? { personality: req.personality } : {}) } } as MatchTicket);
const snap = (over: Partial<StartSnapshot> = {}): StartSnapshot => ({ ticketing: true, req: BOT, live: true, ...over });
const tick = () => new Promise<void>(r => setTimeout(r, 0));

/** A `LocalTickets` on a fake client whose answers the test hands out by hand (`answer`), and timers it fires by hand. */
function rig(opts: { usable?: boolean } = {}) {
  let now = 1000, timerId = 0;
  const due = new Map<number, () => void>();
  const timers: SeatTimers & { fire(): void; fireOne(h: number): void; count(): number } = {
    set(fn) { due.set(++timerId, fn); return timerId; }, clear(h) { due.delete(h as number); },
    fire() { const fns = [...due.values()]; due.clear(); for (const fn of fns) fn(); },
    fireOne(h) { const fn = due.get(h); due.delete(h); fn?.(); }, count: () => timerId,
  };
  const asked: Record<string, unknown>[] = [], answers: ((reply: Reply<MatchTicket>) => void)[] = [], brackets: ((reply: Reply<TournamentBracket>) => void)[] = [];
  const client: TicketClient = {
    usable: () => opts.usable ?? true,
    issue: req => { asked.push(req as unknown as Record<string, unknown>); return new Promise(res => { answers.push(res); }); },
    bracket: () => new Promise(res => { brackets.push(res); }),
    join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(), publicId: vi.fn(), submit: vi.fn(), register: vi.fn(),
  };
  const tickets = createLocalTickets({ client, now: () => now, declared: () => DECLARED, account: () => 'acc-a', log: { info: () => {}, warn: () => {} }, timers });
  /** Answers the oldest unanswered ticket request with a ticket that fits `req`. */
  const answer = async (req: LocalTicketRequest, id = 't1') => { answers.shift()!({ ok: true, status: 201, body: ticketFor(req, id) }); await tick(); };
  return { tickets, timers, asked, answers, brackets, answer, advance: (ms: number) => { now += ms; } };
}
/** Whether `p` has settled by now. */
async function settled(p: Promise<void>): Promise<boolean> {
  let done = false; void p.then(() => { done = true; }); await tick(); return done;
}

describe('a match start and its ticket, from a session snapshot (#1540)', () => {
  it('outside a ticket mode (or in the attract match) a start goes ahead at once, asks nothing and pays as ever', () => {
    const r = rig();
    expect(r.tickets.start(snap({ ticketing: false, req: null, live: false }))).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(r.asked).toHaveLength(0);
  });

  it('a live start without a ticket at hand waits for the one it asks for, then plays on it', async () => {
    const r = rig();
    const a = r.tickets.start(snap());
    expect(a.kind).toBe('wait');
    expect(r.asked).toHaveLength(1);
    await r.answer(BOT);
    expect(await settled((a as { until: Promise<void> }).until)).toBe(true);
    expect(r.tickets.startAfterWait(snap())).toEqual({ kind: 'now', ticket: { id: 't1', seed: 424242, initialFrame: 777, weekendFactor: 1 }, unpaid: false });
    expect(r.asked, 'the rematch ticket is asked next').toHaveLength(2);
  });

  it('a fitting ticket at hand starts at once, live or not, and asks for the next one', async () => {
    const r = rig();
    r.tickets.prime(BOT); await r.answer(BOT);
    expect(r.tickets.start(snap())).toMatchObject({ kind: 'now', ticket: { id: 't1' }, unpaid: false });
    expect(r.asked).toHaveLength(2);
  });

  it('a start that is not live never waits: it asks for the rematch ticket and goes ahead', () => {
    const r = rig();
    expect(r.tickets.start(snap({ live: false }))).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(r.asked).toHaveLength(1);
  });

  it('a live start with nothing in flight goes ahead at once and pays nothing: a guest, guests only, the backoff', async () => {
    const guest = rig({ usable: false });
    expect(guest.tickets.start(snap())).toEqual({ kind: 'now', ticket: null, unpaid: true });
    const guests = rig();
    expect(guests.tickets.start(snap({ req: null }))).toEqual({ kind: 'now', ticket: null, unpaid: true });
    expect(guest.asked.length + guests.asked.length).toBe(0);
    const refused = rig();
    refused.tickets.prime(BOT); refused.answers.shift()!(failure(429, 'too-many-tickets')); await tick();
    expect(refused.tickets.start(snap()), 'in the backoff').toEqual({ kind: 'now', ticket: null, unpaid: true });
    expect(refused.asked).toHaveLength(1);
  });

  it('after an offline failure a start with a request pays nothing even when not live; without a request it pays as ever', async () => {
    const r = rig();
    r.tickets.prime(BOT); r.answers.shift()!(failure(0, 'network')); await tick();
    expect(r.tickets.offline()).toBe(true);
    expect(r.tickets.start(snap({ live: false }))).toEqual({ kind: 'now', ticket: null, unpaid: true });
    expect(r.tickets.start(snap({ live: false, req: null }))).toEqual({ kind: 'now', ticket: null, unpaid: false });
  });

  it('a wait ends at the deadline without an answer; the start pays nothing and the late answer is never used', async () => {
    const r = rig();
    const a = r.tickets.start(snap()) as { kind: 'wait'; until: Promise<void> };
    expect(await settled(a.until)).toBe(false);
    r.timers.fire();
    expect(await settled(a.until)).toBe(true);
    expect(r.tickets.startAfterWait(snap())).toEqual({ kind: 'now', ticket: null, unpaid: true });
    await r.answer(BOT, 'late'); r.advance(1);
    expect(r.tickets.take(BOT), 'the late ticket is not a spare').toBeNull();
  });

  it('each start has one deadline: the wait sets one timer of its own and ends on it even while a later request runs', async () => {
    const r = rig();
    // the tournament plan's chain: the bracket request, then on its reply the first ticket request
    void r.tickets.openBracket('single', 2).then(() => { r.tickets.prime(TOUR); });
    const before = r.timers.count();
    const a = r.tickets.start(snap({ req: null })) as { kind: 'wait'; until: Promise<void> };
    expect(a.kind).toBe('wait');
    expect(r.timers.count() - before, 'the start deadline').toBe(1);
    expect(LOCAL_TICKET_DEADLINE_MS).toBe(1_500);
    r.brackets[0]!({ ok: true, status: 201, body: { bracketId: 'br-1', format: 'single', players: 2 } });
    await tick();
    expect(r.asked, 'the ticket request started on the bracket reply').toHaveLength(1);
    expect(await settled(a.until), 'the wait goes on for it').toBe(false);
    r.timers.fireOne(before + 1);   // only the start's deadline: the ticket request is still running
    expect(await settled(a.until)).toBe(true);
  });

  it('a stale ticket at hand is not used: the live start waits for a fresh one', async () => {
    const r = rig();
    r.tickets.prime(BOT); await r.answer(BOT, 'old');
    r.advance(SPARE_MAX_AGE_MS);
    const a = r.tickets.start(snap());
    expect(a.kind).toBe('wait');
    await r.answer(BOT, 'fresh');
    expect(r.tickets.startAfterWait(snap())).toMatchObject({ ticket: { id: 'fresh' } });
  });

  it('a live tournament start asks for its ticket now and waits for it; a start that is not live asks nothing', async () => {
    const r = rig();
    const a = r.tickets.start(snap({ req: TOUR }));
    expect(a.kind).toBe('wait');
    expect(r.asked[0]).toMatchObject({ mode: 'tournament', bracketId: 'br-1' });
    await r.answer(TOUR);
    expect(r.tickets.startAfterWait(snap({ req: TOUR }))).toMatchObject({ ticket: { id: 't1' } });
    expect(r.asked, 'a tournament take asks for no rematch ticket').toHaveLength(1);
    const calm = rig();
    expect(calm.tickets.start(snap({ req: TOUR, live: false }))).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(calm.asked).toHaveLength(0);
  });

  it('a live start without a request waits for the bracket in flight', async () => {
    const r = rig();
    void r.tickets.openBracket('single', 2);
    const a = r.tickets.start(snap({ req: null })) as { kind: 'wait'; until: Promise<void> };
    expect(a.kind).toBe('wait');
    r.brackets[0]!({ ok: true, status: 201, body: { bracketId: 'br-1', format: 'single', players: 2 } });
    expect(await settled(a.until)).toBe(true);
  });

  it('a live tournament start after the plan primed its ticket waits for that request and sends no second one', async () => {
    const r = rig();
    r.tickets.prime(TOUR);   // the tournament plan
    const a = r.tickets.start(snap({ req: TOUR }));
    expect(a.kind).toBe('wait');
    expect(r.asked, 'no second request').toHaveLength(1);
    await r.answer(TOUR);
    expect(await settled((a as { until: Promise<void> }).until)).toBe(true);
    expect(r.tickets.startAfterWait(snap({ req: TOUR }))).toMatchObject({ ticket: { id: 't1' }, unpaid: false });
    expect(r.asked).toHaveLength(1);
  });

  it('a stale primed tournament ticket makes the live start ask exactly once more and wait for it', async () => {
    const r = rig();
    r.tickets.prime(TOUR); await r.answer(TOUR, 'old');
    r.advance(SPARE_MAX_AGE_MS);   // a long look at the bracket
    const a = r.tickets.start(snap({ req: TOUR }));
    expect(a.kind).toBe('wait');
    expect(r.asked, 'one new request').toHaveLength(2);
    await r.answer(TOUR, 'fresh');
    expect(r.tickets.startAfterWait(snap({ req: TOUR }))).toMatchObject({ ticket: { id: 'fresh' } });
    expect(r.asked).toHaveLength(2);
  });

  it('a live bot start whose next draw differs asks for its own ticket, starts paid on it, then asks for the next one (#1920)', async () => {
    const r = rig();
    const now: LocalTicketRequest = { ...BOT, personality: ['classic', 'lobber'] }, next: LocalTicketRequest = { ...BOT, personality: ['classic', 'smasher'] };
    const a = r.tickets.start(snap({ req: now, next }));
    expect(a.kind).toBe('wait');
    expect(r.asked, 'the ticket of this start').toHaveLength(1);
    expect(r.asked[0]).toMatchObject({ personality: ['classic', 'lobber'] });
    await r.answer(now);
    expect(await settled((a as { until: Promise<void> }).until)).toBe(true);
    expect(r.tickets.startAfterWait(snap({ req: now, next }))).toMatchObject({ kind: 'now', ticket: { id: 't1' }, unpaid: false });
    expect(r.asked, 'then the spare for the next match').toHaveLength(2);
    expect(r.asked[1]).toMatchObject({ personality: ['classic', 'smasher'] });
  });

  it('custom rules with a Classic next draw (a ticket without personality) still start paid on this start\'s ticket (#1920)', async () => {
    const r = rig();
    const rules = { ...BOT.rules, turbo: true, custom: { ...CUSTOM_DEFAULT, on: true, gravity: 1.4, jump: 1.2 } };
    const now: LocalTicketRequest = { ...BOT, rules, personality: ['classic', 'lobber'] }, next: LocalTicketRequest = { ...BOT, rules };
    const a = r.tickets.start(snap({ req: now, next }));
    expect(a.kind).toBe('wait');
    expect(r.asked[0]).toMatchObject({ personality: ['classic', 'lobber'] });
    await r.answer(now);
    expect(r.tickets.startAfterWait(snap({ req: now, next }))).toMatchObject({ ticket: { id: 't1' }, unpaid: false });
    expect(r.asked).toHaveLength(2);
    expect(r.asked[1], 'the Classic spare sends no personality').not.toHaveProperty('personality');
  });

  it('a live start waits out a request in flight for the next match, then asks for its own ticket (#1920)', async () => {
    const r = rig();
    const now: LocalTicketRequest = { ...BOT, personality: ['classic', 'lobber'] }, next: LocalTicketRequest = { ...BOT, personality: ['classic', 'smasher'] };
    r.tickets.prime(next);   // a spare for another draw still in flight
    const a = r.tickets.start(snap({ req: now, next }));
    expect(a.kind).toBe('wait');
    await r.answer(next, 'other');
    expect(r.asked, 'its own ticket, asked when the other one is in').toHaveLength(2);
    expect(r.asked[1]).toMatchObject({ personality: ['classic', 'lobber'] });
    await r.answer(now, 'own');
    expect(await settled((a as { until: Promise<void> }).until)).toBe(true);
    expect(r.tickets.startAfterWait(snap({ req: now, next }))).toMatchObject({ ticket: { id: 'own' }, unpaid: false });
  });

  it('cancelling while another draw is in flight drops its late ticket and sends no follow-up request (#2314)', async () => {
    const r = rig();
    const next: LocalTicketRequest = { ...BOT, personality: ['classic', 'smasher'] };
    r.tickets.prime(next);
    const answer = r.tickets.start(snap());
    expect(answer.kind).toBe('wait');
    if (answer.kind !== 'wait') return;
    answer.cancel?.();
    await r.answer(next, 'late');
    expect(r.asked, 'a cancelled start must not ask for its own ticket later').toHaveLength(1);
    expect(await settled(answer.until)).toBe(true);
    expect(r.tickets.start(snap({ req: next })).kind, 'the cancelled late spare was released').toBe('wait');
    expect(r.asked).toHaveLength(2);
  });

});
