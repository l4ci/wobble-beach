import { describe, expect, it } from 'vitest';
import type { StoredTicket, TicketPatch } from '../src/match-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { NO_PAIR, type PairRow } from '../src/ending-counts';
import { ticketClosing } from '../src/ticket-closing';

const ranked = { mode: 'online', accountId: 'a', opponentAccountId: 'b', ranked: true } as StoredTicket;
const record = { rule: 3, tail: 10, seen: [1, 2], outlasted: null, diverged: null } satisfies TicketPatch['closing'];
const settled = (winner: 0 | 1, ending?: 'one-receipt' | 'departure' | 'afk', finished: 0 | 1 | null = null): TicketPatch => ({
  seat: 0, status: 'settled', result: { winner, ...(ending ? { ending } : {}) } as TicketPatch['result'], closing: record,
  ...(finished === null ? {} : { ends: [finished === 0 ? { finished: true } : null, finished === 1 ? { finished: true } : null] as TicketPatch['ends'] }),
});

const endingOf = (t: StoredTicket, p: TicketPatch) => ticketClosing(t, p, DEFAULT_ENDINGS).ending;

describe('ticket closing: counted ending', () => {
  it('AC-1 reads the kind from the closing and counts a suspect result against the seat that did not deliver: no finished log, or left', () => {
    // One-receipt: against the seat without a finished log, whoever won (relay 3: withholding the log never marks the winner).
    expect(endingOf(ranked, settled(0, 'one-receipt', 0))).toEqual({ kind: 'one-receipt', rankedResult: true, against: 'b' });
    expect(endingOf(ranked, settled(1, 'one-receipt', 1))).toEqual({ kind: 'one-receipt', rankedResult: true, against: 'a' });
    expect(endingOf(ranked, settled(1, 'one-receipt', 0))).toEqual({ kind: 'one-receipt', rankedResult: true, against: 'b' });
    // The finished log may already be stored on the ticket (a status read or the sweep closes it).
    expect(endingOf({ ...ranked, ends: [null, { finished: true }] } as StoredTicket, settled(1, 'one-receipt'))).toEqual({ kind: 'one-receipt', rankedResult: true, against: 'a' });
    // Seat 0 stayed and won: the departure counts against seat 1, the seat that left.
    expect(endingOf(ranked, settled(0, 'departure'))).toEqual({ kind: 'departure', rankedResult: true, against: 'b' });
    expect(endingOf(ranked, settled(1, 'departure'))).toEqual({ kind: 'departure', rankedResult: true, against: 'a' });
    expect(endingOf(ranked, settled(0, 'afk'))).toEqual({ kind: 'other', rankedResult: true, against: null });
    expect(endingOf(ranked, settled(1))).toEqual({ kind: 'other', rankedResult: true, against: null });
    // The no-blame voids (design rule 15) count for the pair, against nobody, and are no result.
    for (const reason of ['diverged', 'interrupted', 'unconfirmed'] as const)
      expect(endingOf(ranked, { seat: 0, status: 'void', reason, closing: record })).toEqual({ kind: reason, rankedResult: false, against: null });
    // Unranked: counted, but no ranked result and against nobody.
    expect(endingOf({ ...ranked, ranked: false }, settled(0, 'departure'))).toEqual({ kind: 'departure', rankedResult: false, against: null });
  });
  it('AC-1 counts nothing for a step that closes nothing, a closing without record, a result-less void that is not suspect, a local or an unjoined ticket', () => {
    expect(endingOf(ranked, { seat: 0, closing: record })).toBeNull();
    expect(endingOf(ranked, { seat: 0, status: 'void', reason: 'interrupted' })).toBeNull();
    // A pair could make these without playing and dilute its share.
    for (const reason of ['version', 'unattested', 'untouched', 'simultaneous'] as const)
      expect(endingOf(ranked, { seat: 0, status: 'void', reason, closing: record })).toBeNull();
    expect(endingOf({ ...ranked, mode: 'bot' }, settled(0))).toBeNull();
    expect(endingOf({ ...ranked, opponentAccountId: null }, { seat: 0, status: 'void', reason: 'diverged', closing: record })).toBeNull();
  });
});

describe('ticket closing: effects', () => {
  const effects = (t: StoredTicket, p: TicketPatch, pair: PairRow | null = null) => ticketClosing(t, p, DEFAULT_ENDINGS).effects(pair);

  it('1995 carries the preopen decision on each reward effect, preserving a suspicious seat for booking', () => {
    const patch = settled(0), pair: PairRow = { ...NO_PAIR, accounts: ['a', 'b'], rankedResults: 8, rankedSuspect: [8, 0] };
    const closing = ticketClosing({ ...ranked, issuedAt: 199 }, patch, DEFAULT_ENDINGS, 200);
    const rewards = closing.effects(pair).filter(e => e.kind === 'book' || e.kind === 'quests' || e.kind === 'progress');
    expect(rewards.find(e => e.kind === 'book')).toEqual({ kind: 'book', result: patch.result, held: [true, false], preopen: true });
    for (const kind of ['quests', 'progress']) expect(rewards.find(e => e.kind === kind)).toEqual({ kind, result: patch.result, held: [true, true] });
  });

  it('rates before publishing, then books and credits the same result and held seats', () => {
    const patch = settled(0), result = patch.result!;
    expect(effects(ranked, patch)).toEqual([
      { kind: 'rate', result }, { kind: 'write-ticket' },
      ...['book', 'progress', 'quests'].map(kind => ({ kind, result, held: null, ...(kind === 'book' ? { preopen: false } : {}) })),
      { kind: 'referral', accounts: ['a', 'b'] },
    ]);
  });

  it('holds a suspicious winner before publishing and logging, then passes the per-seat hold to every reward effect', () => {
    const patch = settled(0), pair: PairRow = { ...NO_PAIR, accounts: ['a', 'b'], rankedResults: 8, rankedSuspect: [8, 0] };
    const before = structuredClone({ patch, pair });
    expect(effects(ranked, patch, pair)).toEqual([
      { kind: 'hold' }, { kind: 'write-ticket' }, { kind: 'log', why: 'suspect-pair' },
      ...['book', 'progress', 'quests'].map(kind => ({ kind, result: patch.result, held: [true, false], ...(kind === 'book' ? { preopen: false } : {}) })),
      { kind: 'referral', accounts: ['a', 'b'] },
    ]);
    expect({ patch, pair }).toEqual(before);
  });

  it('pays an unranked settlement while logging why it has no rating', () => {
    const patch = settled(0);
    expect(effects({ ...ranked, ranked: false }, patch)).toEqual([
      { kind: 'write-ticket' }, { kind: 'log', why: 'unranked' },
      ...['book', 'progress', 'quests'].map(kind => ({ kind, result: patch.result, held: null, ...(kind === 'book' ? { preopen: false } : {}) })),
      { kind: 'referral', accounts: ['a', 'b'] },
    ]);
  });

  it('publishes an open step alone; voids and rejections log without rewards', () => {
    expect(effects(ranked, { seat: 0, seen: [10, null] })).toEqual([{ kind: 'write-ticket' }]);
    for (const patch of [
      { seat: 0, status: 'void', reason: 'interrupted' },
      { seat: 0, status: 'rejected', reason: 'checksum' },
    ] satisfies TicketPatch[]) {
      expect(effects(ranked, patch)).toEqual([{ kind: 'write-ticket' }, { kind: 'log', why: `${patch.status} ${patch.reason}` }]);
    }
  });
});

describe('ticket closing: career gold (#1725)', () => {
  const career = { mode: 'bot', accountId: 'a', opponentAccountId: null, ranked: false, career: { id: 'sunny', next: true } } as unknown as StoredTicket;
  const kinds = (t: StoredTicket, p: TicketPatch) => ticketClosing(t, p, DEFAULT_ENDINGS).effects(null).map(e => e.kind);
  it('a settled career ticket books its career effect after the ticket write, won or lost (gold that waited still goes)', () => {
    for (const winner of [0, 1] as const) {
      const k = kinds(career, { seat: 0, status: 'settled', result: { winner } as TicketPatch['result'] });
      expect(k).toContain('career');
      expect(k.indexOf('career')).toBeGreaterThan(k.indexOf('write-ticket'));
      // #2239: the invite reward check comes last, after the career gold, for the booked seats only.
      expect(k.at(-1)).toBe('referral');
      expect(ticketClosing(career, { seat: 0, status: 'settled', result: { winner } as TicketPatch['result'] }, DEFAULT_ENDINGS).effects(null).at(-1)).toEqual({ kind: 'referral', accounts: ['a'] });
    }
  });
  it('no career effect for a void (a deploy with a new version), a rejected log, an open step or a ticket without an opponent', () => {
    expect(kinds(career, { seat: 0, status: 'void', reason: 'version' })).not.toContain('career');
    expect(kinds(career, { seat: 0, status: 'rejected', reason: 'checksum' })).not.toContain('career');
    expect(kinds(career, { seat: 0 })).not.toContain('career');
    expect(kinds({ ...career, career: null }, { seat: 0, status: 'settled', result: { winner: 0 } as TicketPatch['result'] })).not.toContain('career');
  });
});

it('a playtest match books gold and XP and gives no progress, quest, career or referral credit (#2982)', () => {
  const bot = { mode: 'bot', accountId: 'a', opponentAccountId: null, ranked: false, career: 'sunny', rules: { moves: 1 } } as unknown as StoredTicket;
  const kinds = (t: StoredTicket) => ticketClosing(t, settled(0), DEFAULT_ENDINGS).effects(null).map(e => e.kind).filter(k => k !== 'log');
  expect(kinds(bot)).toEqual(['write-ticket', 'book']);
  expect(kinds({ ...bot, rules: {} } as unknown as StoredTicket)).toEqual(['write-ticket', 'book', 'progress', 'quests', 'career', 'referral']);
});

it('a match of a Bonus Run books gold and XP and counts for quests and achievements only (#2976, #3099)', () => {
  const t = { mode: 'bot', accountId: 'a', opponentAccountId: null, ranked: false, rules: { run: { v: 1, step: 1, picks: [] } } } as unknown as StoredTicket;
  expect(ticketClosing(t, settled(0), DEFAULT_ENDINGS).effects(null).map(e => e.kind).filter(k => k !== 'log')).toEqual(['write-ticket', 'book', 'progress', 'quests']);
});

it('a playtest result never changes a rating, also with a ranked ticket that names the moves (#2982)', () => {
  const kinds = (t: StoredTicket) => ticketClosing(t, settled(0), DEFAULT_ENDINGS).effects(null).map(e => e.kind);
  expect(kinds({ ...ranked, rules: {} } as unknown as StoredTicket)).toContain('rate');
  expect(kinds({ ...ranked, rules: { moves: 1 } } as unknown as StoredTicket)).toEqual(['write-ticket', 'book']);
});
