import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket } from '@wobble/shared/protocol';
import { createLocalTickets, SESSION_WAIT_MS } from '../../../src/app/local-tickets';
import type { Reply, SeatTimers, TicketClient } from '../../../src/app/online/match-ticket';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { selectCareer } from '../../../src/game/career';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { createAppState, type Session } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { marks } from './ticket-reply';

/** A start between page load and the first session read (#2671), at the public session boundary. */
const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-24', weekly: '2026-11-23' } };
type IssueRequest = Parameters<TicketClient['issue']>[0];
const seat = (side: 0 | 1) => side === 0 ? 'p0' : 'p1';
function session(mode: Session['mode'] = 'bot'): Session {
  const rng = seededRng(5), s = createAppState({ createFxState, rng }).session;
  s.mode = mode; s.level = 2; s.match.frame = 777; s.attract = null;
  s.custom = { ...CUSTOM_DEFAULT }; s.turbo = false; s.setsMode = 1;
  return s;
}
const ticketFor = (req: IssueRequest, id = 't1'): MatchTicket => ({ id, side: 0, mode: req.mode, seed: 424242, initialFrame: req.initialFrame, version: CANONICAL_VERSION, expiresAt: 1,
  declared: DECLARED, rules: { mode: req.mode, turbo: req.rules.turbo, setsMode: req.rules.setsMode, level: req.level, custom: { ...req.rules.custom }, ...(req.personality ? { personality: req.personality } : {}) } } as MatchTicket);
const tick = () => new Promise<void>(r => setTimeout(r, 0));
/** Whether `p` has settled by now. */
async function settled(p: Promise<void>): Promise<boolean> {
  let done = false; void p.then(() => { done = true; }); await tick(); return done;
}

/**
 * A `LocalTickets` on a device that holds an account whose session is not known yet: the client is not usable and there is no
 * account until `signIn`; `lookupOver` ends the session read. `device: false` is a device without an account (nothing pending).
 */
function rig(opts: { device?: boolean; client?: boolean } = {}) {
  let timerId = 0, signedIn = false, over = false, release = (): void => {};
  const due = new Map<number, () => void>(), waits: number[] = [];
  const timers: SeatTimers & { fire(): void } = {
    set(fn, ms) { due.set(++timerId, fn); waits.push(ms); return timerId; }, clear(h) { due.delete(h as number); },
    fire() { const fns = [...due.values()]; due.clear(); for (const fn of fns) fn(); },
  };
  const asked: IssueRequest[] = [], answers: ((reply: Reply<MatchTicket>) => void)[] = [];
  const client: TicketClient = {
    usable: () => signedIn,
    issue: req => { asked.push(req); return new Promise(res => { answers.push(res); }); },
    bracket: vi.fn(), join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(), publicId: vi.fn(), submit: vi.fn(), ...marks(), register: vi.fn(),
  };
  const lookup = new Promise<void>(resolve => { release = resolve; });
  const sessionPending = vi.fn(() => (opts.device === false || over ? null : lookup));
  const tickets = createLocalTickets({ client: opts.client === false ? null : client, now: () => 1000, declared: () => DECLARED, account: () => (signedIn ? 'acc-a' : null),
    sessionPending, log: { info: () => {}, warn: () => {} }, timers });
  const answer = async (id = 't1') => { answers.shift()!({ ok: true, status: 201, body: ticketFor(asked[asked.length - 1]!, id) }); await tick(); };
  const s = session();
  return { s, tickets, timers, waits, asked, answer, sessionPending, start: (live = false) => tickets.start(s, seat, () => live),
    signIn: () => { signedIn = true; }, lookupOver: async () => { over = true; release(); await tick(); } };
}

describe('a match start before the account session is known (#2671)', () => {
  it.each([[true], [false]] as const)('a seated bot start waits for the session, then asks for its ticket and plays on it (career: %s)', async career => {
    const r = rig();
    if (career) selectCareer(r.s, CAREER_OPPONENTS[0]!.id);
    const start = r.start();
    expect(start.kind).toBe('wait');
    if (start.kind !== 'wait') throw new Error('expected a waiting start');
    expect(r.asked, 'no request without the session').toHaveLength(0);
    expect(r.waits, 'the one bound of the session wait').toEqual([SESSION_WAIT_MS]);
    expect(await settled(start.until)).toBe(false);
    r.signIn(); await r.lookupOver();
    expect(r.asked, 'the ticket is asked once the session is there').toHaveLength(1);
    if (career) expect(r.asked[0]).toMatchObject({ career: CAREER_OPPONENTS[0]!.id });
    expect(await settled(start.until), 'the start waits on for its ticket').toBe(false);
    await r.answer();
    await start.until;
    expect(start.resume()).toMatchObject({ kind: 'now', ticket: { id: 't1' }, unpaid: false });
  });

  it('a session read that ends without an account lets the start go ahead as without one', async () => {
    const r = rig(), start = r.start();
    if (start.kind !== 'wait') throw new Error('expected a waiting start');
    await r.lookupOver();
    await start.until;
    expect(start.resume()).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(r.asked).toHaveLength(0);
    expect(r.start(), 'the read is over: the next start does not wait').toEqual({ kind: 'now', ticket: null, unpaid: false });
  });

  it('without an answer the wait ends at its bound and the start goes ahead as without an account', async () => {
    const r = rig(), start = r.start();
    if (start.kind !== 'wait') throw new Error('expected a waiting start');
    expect(SESSION_WAIT_MS).toBe(1_500);
    expect(await settled(start.until)).toBe(false);
    r.timers.fire();
    expect(await settled(start.until)).toBe(true);
    expect(start.resume()).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(r.asked).toHaveLength(0);
  });

  it('a device without an account and a build without accounts start at once, with no timer', () => {
    const guest = rig({ device: false });
    expect(guest.start()).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(guest.waits).toHaveLength(0);
    const none = rig({ client: false });
    expect(none.start()).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(none.waits).toHaveLength(0);
    expect(none.sessionPending, 'never asked without an account client').not.toHaveBeenCalled();
  });

  it('only a seated bot start waits: a two-player start and a bot start without a profile go ahead at once', () => {
    const r = rig();
    expect(r.tickets.start(session('2p'), seat, () => false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(r.tickets.start(session(), () => null, () => false)).toEqual({ kind: 'now', ticket: null, unpaid: false });
    expect(r.waits).toHaveLength(0);
  });

  it('a start cancelled during the session wait asks for no ticket when the session arrives', async () => {
    const r = rig(), start = r.start();
    if (start.kind !== 'wait') throw new Error('expected a waiting start');
    start.cancel?.();
    r.signIn(); await r.lookupOver();
    expect(await settled(start.until)).toBe(true);
    expect(r.asked).toHaveLength(0);
  });
});
