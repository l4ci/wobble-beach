import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { NO_PAIR, SUSPECT_KINDS, countedFor, countedPair, endingOf, heldPair, heldSeats, NO_ENDINGS, suspectAccount, type Ending, type EndingKind, type PairCounts } from '../src/ending-counts';
import { isConnectionFault } from '../src/pg-ledger';
import { SWEEP_MAX_FAILURES, sweepFailures, type StoredTicket, type TicketPatch } from '../src/match-store';
import { accountHarness } from './account-saves-contract';
import { endingCountContract } from './ending-counts-contract';

endingCountContract('memory', () => accountHarness(memoryStore(), memoryAuthStore()));

const ranked = { mode: 'online', accountId: 'a', opponentAccountId: 'b', ranked: true } as StoredTicket;
const record = { rule: 3, tail: 10, seen: [1, 2], outlasted: null, diverged: null } satisfies TicketPatch['closing'];
const settled = (winner: 0 | 1, ending?: 'one-receipt' | 'departure' | 'afk', finished: 0 | 1 | null = null): TicketPatch => ({
  seat: 0, status: 'settled', result: { winner, ...(ending ? { ending } : {}) } as TicketPatch['result'], closing: record,
  ...(finished === null ? {} : { ends: [finished === 0 ? { finished: true } : null, finished === 1 ? { finished: true } : null] as TicketPatch['ends'] }),
});

describe('1339 endingOf', () => {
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

describe('1339 suspicious-account rule (thresholds in the ending limits)', () => {
  const ids: [string, string] = ['a', 'b'];
  const run = (endings: Ending[]): PairCounts => endings.reduce((c, e) => countedPair(c, e, ids), NO_PAIR);
  const r = (kind: EndingKind, against: string | null = null, rankedResult = true): Ending => ({ kind, rankedResult, against });
  const lim = { ...DEFAULT_ENDINGS, suspectMin: 3, suspectShare: 0.5 };
  const held = (c: PairCounts, winner: 0 | 1) => heldPair({ ...c, accounts: ids }, ranked, settled(winner), lim);

  it('AC-2 holds a result only when its winner is suspicious: suspectMin results against it, at least suspectShare of the ranked results', () => {
    const three = run([r('one-receipt', 'a'), r('one-receipt', 'a'), r('departure', 'a')]);
    expect(three.rankedSuspect).toEqual([3, 0]);
    expect(held(three, 0)).toBe('suspect-pair');
    expect(held(three, 1)).toBeNull();
    expect(held(run([r('one-receipt', 'a'), r('one-receipt', 'a')]), 0)).toBeNull();
    expect(held(run([r('one-receipt', 'a'), r('one-receipt', 'a'), r('one-receipt', 'a'), r('other'), r('other'), r('other')]), 0)).toBe('suspect-pair');
    expect(held(run([r('one-receipt', 'a'), r('one-receipt', 'a'), r('one-receipt', 'a'), r('other'), r('other'), r('other'), r('other')]), 0)).toBeNull();
    expect(heldPair(null, ranked, settled(0), lim)).toBeNull();
    // The defaults: 8 results against the account, 60 % of the pair's ranked results.
    expect(suspectAccount(7, 7, DEFAULT_ENDINGS)).toBe(false);
    expect(suspectAccount(8, 8, DEFAULT_ENDINGS)).toBe(true);
    expect(suspectAccount(8, 14, DEFAULT_ENDINGS)).toBe(false);
  });
  it('1480 holds the gold of each seat its own count makes suspicious, only on a held ticket: the unblamed seat never', () => {
    const seats = (c: PairCounts, winner: 0 | 1) => heldSeats({ ...c, accounts: ids }, ranked, settled(winner), lim);
    // a has three results against it, b none: a's win holds a only; b's win holds nobody.
    const aOnly = run([r('one-receipt', 'a'), r('one-receipt', 'a'), r('departure', 'a')]);
    expect(seats(aOnly, 0)).toEqual([true, false]);
    expect(seats(aOnly, 1)).toBeNull();
    // Both have three of six against them: either win holds both.
    const both = run([...Array<Ending>(3).fill(r('one-receipt', 'a')), ...Array<Ending>(3).fill(r('one-receipt', 'b'))]);
    expect(seats(both, 0)).toEqual([true, true]);
    expect(seats(both, 1)).toEqual([true, true]);
    // A suspicious loser alone holds nothing: the ticket is not held (its winner is not suspicious).
    expect(seats(run([r('one-receipt', 'b'), r('one-receipt', 'b'), r('one-receipt', 'b')]), 0)).toBeNull();
    expect(heldSeats(null, ranked, settled(0), lim)).toBeNull();
  });
  it('AC-2 decision on #1339: a quitter makes only itself suspicious; its opponent\'s wins stay rated, the quitter\'s own wins are held', () => {
    // b leaves five times: a wins each by departure. Every departure counts against b.
    const quits = run(Array<Ending>(5).fill(r('departure', 'b')));
    expect(quits.rankedSuspect).toEqual([0, 5]);
    expect(held(quits, 0)).toBeNull();
    expect(held(countedPair(quits, r('other'), ids), 0)).toBeNull();
    expect(held(countedPair(quits, r('other'), ids), 1)).toBe('suspect-pair');
    // No-blame voids and unranked games neither trip nor dilute anything.
    const voids = run([r('diverged', null, false), r('interrupted', null, false), r('unconfirmed', null, false), r('interrupted', null, false)]);
    expect(voids).toMatchObject({ endings: 4, rankedResults: 0, rankedSuspect: [0, 0] });
    expect(held(voids, 0)).toBeNull();
    expect(held(voids, 1)).toBeNull();
  });
  it('AC-1 counts an account\'s endings and only the suspect results against it', () => {
    const e = [r('departure', 'b'), r('one-receipt', 'a'), r('other'), r('diverged', null, false)];
    expect(e.reduce((c, x) => countedFor(c, x, 'a'), NO_ENDINGS)).toEqual({ ...NO_ENDINGS, endings: 4, departure: 1, oneReceipt: 1, diverged: 1, rankedResults: 3, rankedSuspect: 1 });
    expect(e.reduce((c, x) => countedFor(c, x, 'b'), NO_ENDINGS)).toEqual({ ...NO_ENDINGS, endings: 4, departure: 1, oneReceipt: 1, diverged: 1, rankedResults: 3, rankedSuspect: 1 });
  });

  // AC-3: realistic honest mixes. Most online games end normally; a lost connection, a rage quit or a crashed tab leaves a
  // departure, an interrupted or an unconfirmed ending, and now and then a one-receipt win when one upload is lost. Even a pair
  // whose every fifth ending is suspect (a bad connection) never marks either account, at any point of a long rivalry.
  it('AC-3 never marks an honest account, at any game of 300, for mixes of up to one suspect ending in five (1000 pairs each)', () => {
    const mulberry = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (const share of [0.02, 0.05, 0.1, 0.15, 0.2]) {
      for (let pair = 1; pair <= 1000; pair++) {
        const rnd = mulberry(pair * 7919 + Math.round(share * 1000));
        let c = NO_PAIR;
        for (let game = 0; game < 300; game++) {
          const kind: EndingKind = rnd() < share ? SUSPECT_KINDS[Math.floor(rnd() * SUSPECT_KINDS.length)]! : 'other';
          const result = kind === 'other' || kind === 'one-receipt' || kind === 'departure';
          c = countedPair(c, r(kind, kind === 'one-receipt' || kind === 'departure' ? ids[rnd() < 0.5 ? 0 : 1] : null, result), ids);
          for (const side of [0, 1] as const)
            if (suspectAccount(c.rankedSuspect[side], c.rankedResults, DEFAULT_ENDINGS)) throw new Error(`honest pair ${pair} (share ${share}) marked after ${c.endings} endings`);
        }
      }
    }
  });
  it('AC-3 a bad evening (seven suspect results in a row against one account) at the start of a rivalry does not trip the default rule', () => {
    expect(suspectAccount(7, 7, DEFAULT_ENDINGS)).toBe(false);
  });
});

describe('1339 sweep faults (review of #1387, decision on #1339)', () => {
  it('fails the run only on a connection or shutdown fault; any other error is the ticket\'s', () => {
    for (const e of [new Error('Connection terminated unexpectedly'), new Error('timeout exceeded when trying to connect'), new Error('Cannot use a pool after calling end on the pool'),
      Object.assign(new Error('reset'), { code: 'ECONNRESET' }), Object.assign(new Error('x'), { code: '08006' }), Object.assign(new Error('x'), { code: '57P01' }),
      Object.assign(new Error('x'), { code: '57P04' }), Object.assign(new Error('x'), { code: '53300' })])
      expect(isConnectionFault(e), String(e)).toBe(true);
    for (const e of [Object.assign(new Error('out of range'), { code: '22003' }), Object.assign(new Error('fk'), { code: '23503' }), Object.assign(new Error('internal'), { code: 'XX000' }),
      Object.assign(new Error('x'), { code: '42P01' }), Object.assign(new Error('x'), { code: '40P01' }), new RangeError('x'), new TypeError('x'), new SyntaxError('x'), new Error('boom'), null, 'boom'])
      expect(isConnectionFault(e), String(e)).toBe(false);
  });
  it('gives a ticket up after the maximum of failures with one line; a settlement clears only its own count', () => {
    const lines: string[] = [], f = sweepFailures(3, l => lines.push(l));
    f.failed('t1'); f.failed('t1'); f.failed('t2');
    expect(f.givenUp()).toEqual([]);
    f.failed('t1');
    expect(f.givenUp()).toEqual(['t1']);
    f.failed('t1');
    expect(lines).toEqual([JSON.stringify({ event: 'sweep-gave-up', ticket: 't1', failures: 3 })]);
    f.failed('t2'); f.settled('t2'); f.failed('t2');
    expect(f.givenUp()).toEqual(['t1']);
    expect(SWEEP_MAX_FAILURES).toBe(10);
  });
});
