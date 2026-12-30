import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MatchTicket } from '@wobble/shared/protocol';
import { createSeatTickets, TICKET_DEADLINE_MS } from '../../../src/app/online/seat-tickets';
import type { IssueOutcome, TicketIssuer } from '../../../src/app/ticket-issuer';
import { CUSTOM_DEFAULT, QUICK_RULES, type RuleInputs } from '../../../src/config/rules';
import type { HandshakePreview } from '../../../src/net/handshake';

// `ticketFor`: the one call for the ticket of an attempt, ranked or not (#2201).

const RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
const DECLARED = { loadout: { skin: 'plain', parts: [], color: 'Blau', ball: 'standard' }, questPeriod: { daily: '2026-11-21', weekly: '2026-11-16' } };
const ticket = (side: 0 | 1, rules: RuleInputs = RULES): MatchTicket => ({
  id: 'T1', side, mode: 'online', seed: 777, rules: { ...rules, mode: 'online', custom: { ...rules.custom }, level: 1 }, initialFrame: 0, version: 'v', expiresAt: 0, declared: DECLARED,
});
const preview = (rules: RuleInputs = RULES): HandshakePreview => ({ rules, seed: 777, daytime: 'dusk', seasons: [], host: {} as HandshakePreview['host'], ticket: 'T1' });
const issued = (t: MatchTicket): Promise<IssueOutcome> => Promise.resolve({ kind: 'issued', ticket: t });

function setup() {
  vi.useFakeTimers();
  const issuer = { wanted: vi.fn(() => true), retryInMs: () => 0, askAgain: () => {}, issue: vi.fn(() => issued(ticket(0))), join: vi.fn(() => issued(ticket(1))), pass: vi.fn(() => Promise.resolve({ ok: true as const, body: { pass: 'PASS1', expiresAt: 0 } })), bracket: vi.fn(), failed: vi.fn() } satisfies TicketIssuer;
  const log = { info: vi.fn(), warn: vi.fn() };
  const tickets = createSeatTickets({ issuer, usable: () => true, profile: () => 'p1', declared: () => DECLARED, log });
  return { tickets, issuer, attempt: { ranked: tickets.rankedWait() } };
}

describe('ticketFor', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('asks for nothing where a match does not pay, so no ticket stays open on the server', async () => {
    const t = setup();
    expect(await t.tickets.ticketFor(t.attempt, { kind: 'host', policy: 'none', rules: RULES, event: null })).toBeNull();
    expect(await t.tickets.ticketFor(t.attempt, { kind: 'guest', policy: 'none', preview: preview() })).toBeNull();
    expect(t.issuer.issue).not.toHaveBeenCalled(); expect(t.issuer.join).not.toHaveBeenCalled();
  });

  it('casual host: issues a ticket for the rules', async () => {
    const t = setup();
    await expect(t.tickets.ticketFor(t.attempt, { kind: 'host', policy: 'issued', rules: RULES, event: null })).resolves.toMatchObject({ id: 'T1', side: 0 });
    expect(t.issuer.issue).toHaveBeenCalledTimes(1);
  });

  it('casual guest: joins the ticket the hello names', async () => {
    const t = setup();
    await expect(t.tickets.ticketFor(t.attempt, { kind: 'guest', policy: 'issued', preview: preview() })).resolves.toMatchObject({ id: 'T1', side: 1 });
    expect(t.issuer.join).toHaveBeenCalledTimes(1);
  });

  it('ranked host: takes the ticket the server sent, also when it came before the ask', async () => {
    const t = setup();
    t.attempt.ranked.deliver(ticket(0, QUICK_RULES));
    await expect(t.tickets.ticketFor(t.attempt, { kind: 'host', policy: 'paired', rules: QUICK_RULES, event: null })).resolves.toMatchObject({ id: 'T1' });
    expect(t.issuer.issue).not.toHaveBeenCalled();
  });

  it('ranked guest: waits for the server ticket that arrives later, and takes it when hello names it', async () => {
    const t = setup();
    const got = t.tickets.ticketFor(t.attempt, { kind: 'guest', policy: 'paired', preview: preview(QUICK_RULES) });
    t.attempt.ranked.deliver(ticket(1, QUICK_RULES));
    await expect(got).resolves.toMatchObject({ id: 'T1', side: 1 });
    expect(t.issuer.join).not.toHaveBeenCalled();
  });

  it('ranked guest: no ticket within the deadline is refused, never an unverified match', async () => {
    const t = setup();
    const got = t.tickets.ticketFor(t.attempt, { kind: 'guest', policy: 'paired', preview: preview(QUICK_RULES) });
    await vi.advanceTimersByTimeAsync(TICKET_DEADLINE_MS);
    await expect(got).resolves.toBe('refused');
  });

  it('ranked host: no ticket within the deadline refuses the room', async () => {
    const t = setup();
    const got = t.tickets.ticketFor(t.attempt, { kind: 'host', policy: 'paired', rules: QUICK_RULES, event: null });
    await vi.advanceTimersByTimeAsync(TICKET_DEADLINE_MS);
    await expect(got).resolves.toBe('refused');
  });

  it('each attempt has its own ranked wait', async () => {
    const t = setup();
    t.attempt.ranked.deliver(ticket(1, QUICK_RULES));
    const next = t.tickets.rankedWait();
    const got = next.next();
    await vi.advanceTimersByTimeAsync(TICKET_DEADLINE_MS);
    await expect(got).resolves.toBeNull();
  });
});
