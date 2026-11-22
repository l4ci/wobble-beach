import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { NO_ENDINGS, SUSPECT_KINDS, counted, endingKind, heldPair, suspectPair, type EndingCounts, type EndingKind } from '../src/ending-counts';
import { SWEEP_MAX_FAILURES, isTicketFault, sweepFailures, type StoredTicket, type TicketPatch } from '../src/match-store';
import { accountHarness } from './account-saves-contract';
import { endingCountContract } from './ending-counts-contract';

endingCountContract('memory', () => accountHarness(memoryStore(), memoryAuthStore()));

const online = { mode: 'online', accountId: 'a', opponentAccountId: 'b' } as StoredTicket;
const record = { rule: 3, tail: 10, seen: [1, 2], outlasted: null, diverged: null } satisfies TicketPatch['closing'];
const result = (ending?: 'one-receipt' | 'departure' | 'afk') => ({ ...(ending ? { ending } : {}) }) as TicketPatch['result'];

describe('1339 endingKind', () => {
  it('AC-1 reads the kind from the closing: the suspect voids and wins by name, every other closing as other', () => {
    for (const reason of ['diverged', 'interrupted', 'unconfirmed'] as const)
      expect(endingKind(online, { seat: 0, status: 'void', reason, closing: record })).toBe(reason);
    // A void without a result that is not suspect counts nothing: a pair could make it without playing and dilute its share.
    for (const reason of ['version', 'unattested', 'untouched', 'simultaneous'] as const)
      expect(endingKind(online, { seat: 0, status: 'void', reason, closing: record })).toBeNull();
    expect(endingKind(online, { seat: 0, status: 'settled', result: result('one-receipt'), closing: record })).toBe('one-receipt');
    expect(endingKind(online, { seat: 0, status: 'settled', result: result('departure'), closing: record })).toBe('departure');
    expect(endingKind(online, { seat: 0, status: 'settled', result: result('afk'), closing: record })).toBe('other');
    expect(endingKind(online, { seat: 0, status: 'settled', result: result(), closing: record })).toBe('other');
  });
  it('AC-1 counts nothing for a step that closes nothing, a closing without record, a local or an unjoined ticket', () => {
    expect(endingKind(online, { seat: 0, closing: record })).toBeNull();
    expect(endingKind(online, { seat: 0, status: 'void', reason: 'interrupted' })).toBeNull();
    expect(endingKind({ ...online, mode: 'bot' }, { seat: 0, status: 'settled', result: result(), closing: record })).toBeNull();
    expect(endingKind({ ...online, opponentAccountId: null }, { seat: 0, status: 'void', reason: 'diverged', closing: record })).toBeNull();
  });
});

describe('1339 suspicious-pair rule (thresholds in the ending limits)', () => {
  const run = (kinds: EndingKind[], ranked = true, from = NO_ENDINGS): EndingCounts => kinds.reduce((c, k) => counted(c, k, ranked), from);
  it('AC-2 trips at suspectMin suspect endings that are at least suspectShare of all, and only then', () => {
    const lim = { ...DEFAULT_ENDINGS, suspectMin: 3, suspectShare: 0.5 };
    expect(suspectPair(run(['one-receipt', 'departure']), lim)).toBe(false);
    expect(suspectPair(run(['one-receipt', 'departure', 'diverged']), lim)).toBe(true);
    expect(suspectPair(run(['one-receipt', 'departure', 'diverged', 'other', 'other', 'other']), lim)).toBe(true);
    expect(suspectPair(run(['one-receipt', 'departure', 'diverged', 'other', 'other', 'other', 'other']), lim)).toBe(false);
    expect(heldPair(run(['one-receipt', 'departure', 'diverged']), lim)).toBe('suspect-pair');
    expect(heldPair(null, lim)).toBeNull();
    // Ranked only: unranked games between the two (normal or suspect) neither trip nor dilute it.
    expect(suspectPair(run(['one-receipt', 'departure', 'diverged'], false), lim)).toBe(false);
    expect(suspectPair(run(Array<EndingKind>(20).fill('other'), false, run(['one-receipt', 'departure', 'diverged'])), lim)).toBe(true);
    expect(run(['one-receipt', 'other'], true, run(['other', 'departure'], false))).toEqual({ ...NO_ENDINGS, endings: 4, oneReceipt: 1, departure: 1, ranked: 2, rankedSuspect: 1 });
    // The defaults: 8 suspect endings, 60 % of the pair's.
    expect(suspectPair(run(Array<EndingKind>(7).fill('one-receipt')), DEFAULT_ENDINGS)).toBe(false);
    expect(suspectPair(run(Array<EndingKind>(8).fill('one-receipt')), DEFAULT_ENDINGS)).toBe(true);
  });

  // AC-3: realistic honest mixes. Most online games end normally; a lost connection, a rage quit or a crashed tab leaves a
  // departure, an interrupted or an unconfirmed ending, and now and then a one-receipt win when one upload is lost. Even a pair
  // whose every fifth ending is suspect (a bad connection) never trips the default rule, at any point of a long rivalry.
  it('AC-3 never marks an honest pair, at any game of 300, for mixes of up to one suspect ending in five (1000 pairs each)', () => {
    const mulberry = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (const share of [0.02, 0.05, 0.1, 0.15, 0.2]) {
      for (let pair = 1; pair <= 1000; pair++) {
        const r = mulberry(pair * 7919 + Math.round(share * 1000));
        let c = NO_ENDINGS;
        for (let game = 0; game < 300; game++) {
          c = counted(c, r() < share ? SUSPECT_KINDS[Math.floor(r() * SUSPECT_KINDS.length)]! : 'other', true);
          if (suspectPair(c, DEFAULT_ENDINGS)) throw new Error(`honest pair ${pair} (share ${share}) marked after ${c.endings} endings`);
        }
      }
    }
  });
  it('AC-3 a bad evening (five suspect endings in a row) at the start of a rivalry does not trip the default rule', () => {
    expect(suspectPair(run(['interrupted', 'departure', 'interrupted', 'unconfirmed', 'one-receipt']), DEFAULT_ENDINGS)).toBe(false);
    expect(suspectPair(run(['interrupted', 'departure', 'interrupted', 'unconfirmed', 'one-receipt', 'diverged', 'departure']), DEFAULT_ENDINGS)).toBe(false);
  });
});

describe('1339 sweep faults (review of #1387)', () => {
  it('counts a value or constraint fault and a JavaScript fault as the ticket\'s; a lost connection or a shutdown is not', () => {
    for (const e of [Object.assign(new Error('out of range'), { code: '22003' }), Object.assign(new Error('fk'), { code: '23503' }), new RangeError('x'), new TypeError('x')])
      expect(isTicketFault(e), String(e)).toBe(true);
    for (const e of [new Error('Connection terminated unexpectedly'), Object.assign(new Error('reset'), { code: 'ECONNRESET' }), Object.assign(new Error('x'), { code: '08006' }),
      Object.assign(new Error('x'), { code: '57P01' }), Object.assign(new Error('x'), { code: '40P01' }), null, 'boom'])
      expect(isTicketFault(e), String(e)).toBe(false);
  });
  it('gives a ticket up after the maximum of failures in a row with one line; a settlement or another ticket resets nothing else', () => {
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
