import { describe, expect, it, vi } from 'vitest';
import { weeklyEventAt, type MatchTicket } from '@wobble/shared/protocol';
import { createSeatTickets, type SeatTicketDeps } from '../../../src/app/online/seat-tickets';
import type { IssueOutcome, TicketIssuer } from '../../../src/app/ticket-issuer';
import { CUSTOM_DEFAULT, QUICK_RULES, type RuleInputs } from '../../../src/config/rules';
import type { HandshakePreview, HandshakeResult } from '../../../src/net/handshake';

// The ticket choice and seat checks of an online match (#1996), without a service, signalling or `vi.mock`.

const RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
const DECLARED = { loadout: { skin: 'plain', parts: [], color: 'Blau', ball: 'standard' }, questPeriod: { daily: '2026-11-21', weekly: '2026-11-16' } };
const ticket = (side: 0 | 1, over: Partial<MatchTicket> = {}, rules: RuleInputs = RULES): MatchTicket => ({
  id: 'T1', side, mode: 'online', seed: 777, rules: { ...rules, mode: 'online', custom: { ...rules.custom }, level: 1 }, initialFrame: 0, version: 'v', expiresAt: 0, declared: DECLARED, ...over,
});
const preview = (over: Partial<HandshakePreview> = {}): HandshakePreview =>
  ({ rules: RULES, seed: 777, daytime: 'dusk', seasons: [], host: {} as HandshakePreview['host'], ticket: 'T1', ...over });
const result = (seed = 777): HandshakeResult => ({ seed } as HandshakeResult);
const issued = (t: MatchTicket): Promise<IssueOutcome> => Promise.resolve({ kind: 'issued', ticket: t });
const failed = (status: number, why = 'refused'): Promise<IssueOutcome> => Promise.resolve({ kind: 'failed', failure: { why, status, offline: false } });

function setup(over: Partial<TicketIssuer> | null = {}, usable = true) {
  const issuer = over === null ? null : {
    wanted: vi.fn(() => true),
    retryInMs: () => 0, askAgain: () => {},
    issue: vi.fn(() => issued(ticket(0))),
    join: vi.fn(() => issued(ticket(1))),
    pass: vi.fn(() => Promise.resolve({ ok: true as const, body: { pass: 'PASS1', expiresAt: 0 } })), bracket: vi.fn(),
    failed: vi.fn(),
    ...over,
  } satisfies TicketIssuer;
  const log = { info: vi.fn(), warn: vi.fn() };
  const who = { profile: 'p1' as string | null };
  const deps: SeatTicketDeps = { issuer, usable: () => usable, profile: () => who.profile, declared: () => DECLARED, log };
  return { tickets: createSeatTickets(deps), issuer, log, who };
}
const noRanked = () => Promise.reject(new Error('a casual host never waits for a ranked ticket'));

describe('#2886: the ticket belongs to the profile that plays', () => {
  it('host, guest and ranked search each name it; null only without a profile', async () => {
    const t = setup(), named = expect.objectContaining({ profileId: 'p1' }) as unknown;
    const wait = t.tickets.rankedWait();
    await t.tickets.issue(RULES);
    await t.tickets.forGuest(preview());
    await expect(t.tickets.pass(wait)).resolves.toMatchObject({ pass: 'PASS1' });
    expect(t.issuer!.issue).toHaveBeenCalledWith(named);
    expect(t.issuer!.join).toHaveBeenCalledWith(named, expect.anything());
    expect(t.issuer!.pass).toHaveBeenCalledWith(named);
    t.who.profile = null;
    await t.tickets.issue(RULES);
    expect(t.issuer!.issue).toHaveBeenLastCalledWith(expect.objectContaining({ profileId: null }));
  });

  it('a profile switch between the ask and the start drops the ticket: the wrong profile is never booked', async () => {
    const t = setup(), wait = t.tickets.rankedWait();
    const host = await t.tickets.issue(RULES), guest = await t.tickets.forGuest(preview());
    await t.tickets.pass(wait);
    wait.deliver(ticket(0));
    const ranked = await wait.next();
    for (const [got, side] of [[host, 0], [guest, 1], [ranked, 0]] as const) {
      t.who.profile = 'p1';
      expect(t.tickets.seat(got, result(), side)).toBe(got);
      t.who.profile = 'p2';
      expect(t.tickets.seat(got, result(), side)).toBeNull();
    }
    expect(t.log.warn).toHaveBeenCalledWith('match ticket T1: asked for another profile, not verified');
  });
});

describe('host: which ticket the hello names', () => {
  it('issued and wanted: asks the route with the rules and the event, and takes its ticket', async () => {
    const t = setup(), event = weeklyEventAt(Date.UTC(2026, 10, 18, 12));
    await expect(t.tickets.forHost('issued', RULES, event, noRanked)).resolves.toMatchObject({ id: 'T1', side: 0 });
    expect(t.issuer!.issue).toHaveBeenCalledWith({ mode: 'online', rules: RULES, profileId: 'p1', declared: DECLARED,
      event: { kind: event.kind, catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId } });
  });

  it('issued but not wanted (signed out, routes off): no request, no ticket', async () => {
    const t = setup({ wanted: vi.fn(() => false) });
    await expect(t.tickets.forHost('issued', RULES, null, noRanked)).resolves.toBeNull();
    expect(t.issuer!.issue).not.toHaveBeenCalled();
    expect(t.tickets.wanted()).toBe(false);
  });

  it('no account API: no ticket and never wanted', async () => {
    const t = setup(null);
    expect(t.tickets.wanted()).toBe(false);
    await expect(t.tickets.issue(RULES)).resolves.toBeNull();
  });

  it('a refusal or a differing ticket plays unverified with a warning; a 404 stays silent', async () => {
    const refused = setup({ issue: vi.fn(() => failed(429, 'too many open tickets')) });
    await expect(refused.tickets.issue(RULES)).resolves.toBeNull();
    expect(refused.log.warn).toHaveBeenCalledWith('match ticket: not issued (too many open tickets), the match is not verified');
    const differs = setup({ issue: vi.fn(() => Promise.resolve({ kind: 'differs' as const, ticket: ticket(0, { id: 'T9' }) })) });
    await expect(differs.tickets.issue(RULES)).resolves.toBeNull();
    expect(differs.log.warn).toHaveBeenCalledWith('match ticket T9: differs from the match, not verified');
    const off = setup({ issue: vi.fn(() => failed(404)) });
    await expect(off.tickets.issue(RULES)).resolves.toBeNull();
    expect(off.log.warn).not.toHaveBeenCalled();
  });

  it('paired: takes the server ticket for seat 0 under the quick rules, never the issue route', async () => {
    const t = setup(), server = ticket(0, { id: 'R1' }, QUICK_RULES);
    await expect(t.tickets.forHost('paired', QUICK_RULES, null, () => Promise.resolve(server))).resolves.toBe(server);
    expect(t.issuer!.issue).not.toHaveBeenCalled();
  });

  it('paired: a ticket that did not come, or is for the other seat or other rules, refuses the room', async () => {
    const t = setup();
    await expect(t.tickets.forHost('paired', QUICK_RULES, null, () => Promise.resolve(null))).resolves.toBe('refused');
    expect(t.log.warn).toHaveBeenLastCalledWith('ranked ticket (none): did not come, the room never runs');
    await expect(t.tickets.forHost('paired', QUICK_RULES, null, () => Promise.resolve(ticket(1, { id: 'R2' }, QUICK_RULES)))).resolves.toBe('refused');
    expect(t.log.warn).toHaveBeenLastCalledWith('ranked ticket R2: not for this seat or these rules, the room never runs');
    await expect(t.tickets.forHost('paired', QUICK_RULES, null, () => Promise.resolve(ticket(0, { id: 'R3' }, { ...QUICK_RULES, setsMode: 3 })))).resolves.toBe('refused');
  });
});

describe('guest: which ticket the seat joins', () => {
  it('joins the ticket hello names, with hello\'s id, seed and rules', async () => {
    const t = setup();
    await expect(t.tickets.forGuest(preview())).resolves.toMatchObject({ id: 'T1', side: 1 });
    expect(t.issuer!.join).toHaveBeenCalledWith(expect.objectContaining({ declared: DECLARED }), { id: 'T1', seed: 777, rules: RULES });
  });

  it('no ticket in hello, signed out or no account API: no join', async () => {
    const t = setup();
    await expect(t.tickets.forGuest(preview({ ticket: undefined }))).resolves.toBeNull();
    const out = setup({}, false);
    await expect(out.tickets.forGuest(preview())).resolves.toBeNull();
    await expect(setup(null).tickets.forGuest(preview())).resolves.toBeNull();
    expect(t.issuer!.join).not.toHaveBeenCalled();
    expect(out.issuer!.join).not.toHaveBeenCalled();
  });

  it('a failed or differing join plays unverified with a warning', async () => {
    const t = setup({ join: vi.fn(() => failed(0, 'timeout')) });
    await expect(t.tickets.forGuest(preview())).resolves.toBeNull();
    expect(t.log.warn).toHaveBeenCalledWith('match ticket T1: not joined (timeout), the match is not verified');
    const d = setup({ join: vi.fn(() => Promise.resolve({ kind: 'differs' as const, ticket: ticket(1) })) });
    await expect(d.tickets.forGuest(preview())).resolves.toBeNull();
    expect(d.log.warn).toHaveBeenCalledWith('match ticket T1: differs from the host\'s hello, the match is not verified');
  });

  it('ranked: the server ticket stands only when hello names exactly it under the quick rules', () => {
    const t = setup(), server = ticket(1, { id: 'R1' }, QUICK_RULES), hello = preview({ rules: QUICK_RULES, ticket: 'R1' });
    expect(t.tickets.forRankedGuest(server, hello)).toBe(server);
    expect(t.tickets.forRankedGuest(null, hello)).toBeNull();
    expect(t.log.warn).toHaveBeenLastCalledWith('ranked ticket (none): did not come, the pairing is dropped');
    expect(t.tickets.forRankedGuest(server, { ...hello, ticket: 'R2' })).toBeNull();
    expect(t.log.warn).toHaveBeenLastCalledWith('ranked ticket R1: differs from the host\'s hello, the pairing is dropped');
    expect(t.tickets.forRankedGuest(server, { ...hello, seed: 1 })).toBeNull();
    expect(t.tickets.forRankedGuest(ticket(0, { id: 'R1' }, QUICK_RULES), hello)).toBeNull();
    const custom = { ...QUICK_RULES, setsMode: 3 as const };
    expect(t.tickets.forRankedGuest(ticket(1, { id: 'R1' }, custom), { ...hello, rules: custom })).toBeNull();
  });
});

describe('seat: the ticket belongs to the match about to play', () => {
  it('side and seed match: the seat is verified', () => {
    const t = setup(), own = ticket(1);
    expect(t.tickets.seat(own, result(), 1)).toBe(own);
    expect(t.tickets.seat(null, result(), 1)).toBeNull();
    expect(t.log.warn).not.toHaveBeenCalled();
  });

  it('another side or another seed: unverified, with a warning', () => {
    const t = setup();
    expect(t.tickets.seat(ticket(1), result(), 0)).toBeNull();
    expect(t.tickets.seat(ticket(1), result(5), 1)).toBeNull();
    expect(t.log.warn).toHaveBeenCalledWith('match ticket T1: not this match, not verified');
  });
});
