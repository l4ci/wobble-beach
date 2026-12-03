import { oneFinished, type EndingLimits } from './match-endings';
import type { StoredTicket, TicketPatch } from './match-store';

/**
 * Non-normal online endings per account and per pair of accounts (#1339, design note 2026-11-15, 9.10 rule 25). Two accounts
 * that fabricate results together can settle any online result (threat J); what they leave behind is a run of endings an
 * honest pair seldom produces. Every closing of an online ticket with two seats and a closing record is counted once, in the
 * transaction (memory: the write) that closes it: one row per account and one per pair, counters only, so storage stays bounded
 * by the number of accounts and pairs, never by the number of tickets.
 *
 * A suspect result counts against one account only, the seat that failed to deliver (maintainer decision on #1339, 2026-11-22):
 * a one-receipt win against the seat that sent no finished log, a departure against the seat that left. The no-blame voids
 * (diverged, interrupted, unconfirmed; design rule 15) are counted for the pair but against nobody. So a player who quits, cuts
 * the link or plays to the end and sends no log makes only itself suspicious and never holds back the other player's gains.
 * The other side of that choice: two colluders who pump wins through a silent partner look exactly like that partner quitting,
 * so the partner is marked and the winner's gains stay rated.
 */
export const SUSPECT_KINDS = ['diverged', 'interrupted', 'unconfirmed', 'one-receipt', 'departure'] as const;
export type SuspectKind = typeof SUSPECT_KINDS[number];
/** What one closing counts as: a suspect kind, or `other` (a normal or AFK settlement). */
export type EndingKind = SuspectKind | 'other';

interface KindCounts {
  /** Every counted closing, the suspect ones included. */
  endings: number;
  diverged: number;
  interrupted: number;
  unconfirmed: number;
  /** One-receipt wins (R3, R4). */
  oneReceipt: number;
  /** Departure wins (R5). */
  departure: number;
  /** Settled ranked tickets: the results the rule weighs a suspect count against. */
  rankedResults: number;
}
/** One account's counts: the endings it played in, and `rankedSuspect`, the ranked suspect results counted against it. */
export interface EndingCounts extends KindCounts { rankedSuspect: number }
/** One pair's counts: the endings the two played, and the ranked suspect results counted against each, in the order asked for. */
export interface PairCounts extends KindCounts { rankedSuspect: [number, number] }
/** A pair's stored counts with its two accounts, the lower id first (the PostgreSQL row's key). */
export interface PairRow extends PairCounts { accounts: [string, string] }

export const NO_ENDINGS: EndingCounts = { endings: 0, diverged: 0, interrupted: 0, unconfirmed: 0, oneReceipt: 0, departure: 0, rankedResults: 0, rankedSuspect: 0 };

const FIELD: Record<SuspectKind, Exclude<keyof KindCounts, 'endings' | 'rankedResults'>> = { diverged: 'diverged', interrupted: 'interrupted', unconfirmed: 'unconfirmed', 'one-receipt': 'oneReceipt', departure: 'departure' };
const isSuspect = (k: string | undefined | null): k is SuspectKind => (SUSPECT_KINDS as readonly string[]).includes(k ?? '');

/** One counted closing: its kind, whether it is a ranked result, and the account a suspect result counts against (else null). */
export interface Ending { kind: EndingKind; rankedResult: boolean; against: string | null }

const accountOf = (t: StoredTicket, seat: 0 | 1): string => (seat === 0 ? t.accountId! : t.opponentAccountId!);

/**
 * What `p` closing `t` counts as; null when it counts nothing: a step that closes nothing, a local or unjoined ticket, a closing
 * without a closing record (the ranked queue's void of a ticket that never started, `voidOpen`), or a void without a result that
 * is not suspect (`version`, `unattested`, `untouched`, `simultaneous`): a pair could make those cheaply, without playing, and
 * dilute its share. The kind is read from what the ticket row stores anyway (status, reason, the result's ending), so no ticket
 * column is added.
 */
export function endingOf(t: StoredTicket, p: TicketPatch): Ending | null {
  if (!p.status || !p.closing || t.mode !== 'online' || t.accountId === null || t.opponentAccountId === null || t.opponentAccountId === t.accountId) return null;
  if (p.status === 'void') return isSuspect(p.reason) ? { kind: p.reason, rankedResult: false, against: null } : null;
  if (!p.result) return null;
  const kind = isSuspect(p.result.ending) ? p.result.ending : 'other', winner = p.result.winner;
  // One-receipt (R3, R4): the seat without a finished log, whoever won. Departure (R5): the loser, the seat that left.
  const finished = kind === 'one-receipt' ? oneFinished({ ends: p.ends ?? t.ends }) : null;
  const silent: 0 | 1 | null = kind === 'one-receipt' ? (finished === null ? null : finished === 0 ? 1 : 0) : kind === 'departure' ? (winner === 0 ? 1 : 0) : null;
  const against = silent === null ? null : accountOf(t, silent);
  return { kind, rankedResult: t.ranked, against: t.ranked ? against : null };
}

const kinds = <C extends KindCounts>(c: C, e: Ending): C => {
  const next = { ...c, endings: c.endings + 1, rankedResults: c.rankedResults + (e.rankedResult ? 1 : 0) };
  if (e.kind !== 'other') next[FIELD[e.kind]]++;
  return next;
};
/** `c`, the counts of `account`, with one more closing `e`. */
export const countedFor = (c: EndingCounts, e: Ending, account: string): EndingCounts => {
  const next = kinds(c, e);
  if (e.against === account) next.rankedSuspect++;
  return next;
};
/** `c`, the counts of the pair `accounts` (lower id first), with one more closing `e`. */
export const countedPair = (c: PairCounts, e: Ending, accounts: [string, string]): PairCounts => {
  const next = kinds(c, e);
  next.rankedSuspect = [c.rankedSuspect[0] + (e.against === accounts[0] ? 1 : 0), c.rankedSuspect[1] + (e.against === accounts[1] ? 1 : 0)];
  return next;
};
export const NO_PAIR: PairCounts = { ...NO_ENDINGS, rankedSuspect: [0, 0] };

/** The thresholds of the rule; they live in the ending limits (`DEFAULT_ENDINGS`, overridable per deployment), not here. */
export type SuspectRule = Pick<EndingLimits, 'suspectMin' | 'suspectShare'>;
/**
 * AC-2: one account of a pair is suspicious once at least `suspectMin` ranked suspect results of the pair count against it and
 * they make up at least `suspectShare` of the pair's ranked results. Ranked only: unranked games between the two (a room code
 * they choose) cannot dilute it.
 */
export const suspectAccount = (suspect: number, rankedResults: number, rule: SuspectRule): boolean =>
  suspect >= rule.suspectMin && suspect >= rule.suspectShare * rankedResults;
/**
 * The reason the ranked result `p` settles `t` with changes no Elo (logged as `rating-unchanged`), or null: its winner is
 * suspicious in `pair`, the pair's counts with this closing. Only the winner is judged, and suspect results count against the
 * seat that did not deliver, so the other seat's quitting or withheld log never holds back the winner's gain; a suspicious
 * account's own wins against that opponent are held, for both seats. A pump through a silent partner therefore looks like
 * that partner quitting: the partner is marked, the winner's gains stay rated (known limit, the price of that decision).
 */
export const heldPair = (pair: PairRow | null, t: StoredTicket, p: TicketPatch, rule: SuspectRule): string | null => {
  if (!pair || !p.result) return null;
  const side = pair.accounts.indexOf(accountOf(t, p.result.winner));
  return side >= 0 && suspectAccount(pair.rankedSuspect[side]!, pair.rankedResults, rule) ? 'suspect-pair' : null;
};

/** Per seat of a ticket (0: `accountId`, 1: `opponentAccountId`): whether its match gold is held (#1480). */
export type HeldSeats = readonly [boolean, boolean];
/**
 * The seats whose match gold the rule holds when `p` settles `t` (#1445, decision on #1480), or null when it holds none: a held
 * ticket (`heldPair`) holds each seat whose own ranked suspect count makes it suspicious in `pair`. The winner always is; the
 * other seat only when its own count makes it suspicious too, so a seat the counters do not blame is paid at once. The one
 * place that decides it: the ledger booking reads it, and so does anything else a held seat must not earn from the match.
 */
export const heldSeats = (pair: PairRow | null, t: StoredTicket, p: TicketPatch, rule: SuspectRule): HeldSeats | null => {
  if (!pair || heldPair(pair, t, p, rule) === null) return null;
  const suspicious = (seat: 0 | 1): boolean => {
    const side = pair.accounts.indexOf(accountOf(t, seat));
    return side >= 0 && suspectAccount(pair.rankedSuspect[side]!, pair.rankedResults, rule);
  };
  return [suspicious(0), suspicious(1)];
};

/** The pair's key: both account ids, the lower first (the PostgreSQL row's primary key and its lock order). */
export const pairOf = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
/** A stored pair row read in the order `a`, `b`. */
export const pairFor = (row: PairRow, a: string): PairCounts => {
  const { accounts, ...c } = row;
  return accounts[0] === a ? { ...c, rankedSuspect: [c.rankedSuspect[0], c.rankedSuspect[1]] } : { ...c, rankedSuspect: [c.rankedSuspect[1], c.rankedSuspect[0]] };
};

/** Read side (the server's own; no route reads it yet). */
export interface EndingCountStore {
  account(accountId: string): Promise<EndingCounts | null>;
  /** The pair's counts, `rankedSuspect` in the order `a`, `b`. */
  pair(a: string, b: string): Promise<PairCounts | null>;
  /**
   * Removes the account's rows. The memory store's account-deletion purge calls it; on PostgreSQL the rows go with the account
   * row (FK cascade) and nothing calls it but tests.
   */
  deleteAllForAccount(accountId: string): Promise<void>;
}
/** The memory match store's write: the pair's counts with this closing, and `commit` to store them once the step cannot fail. */
export interface EndingCounter { count(t: StoredTicket, e: Ending): { pair: PairRow; commit: () => void } }

/** In-memory twin of `pgEndingCountStore`. */
export function memoryEndingCounts(): EndingCountStore & EndingCounter {
  const accounts = new Map<string, EndingCounts>(), pairs = new Map<string, PairRow>();
  const key = (a: string, b: string): string => pairOf(a, b).join(' ');
  return {
    count(t, e) {
      const a = t.accountId!, b = t.opponentAccountId!, k = key(a, b), ids = pairOf(a, b);
      const pair: PairRow = { ...countedPair(pairs.get(k) ?? NO_PAIR, e, ids), accounts: ids };
      return { pair: structuredClone(pair), commit: () => { for (const s of [a, b]) accounts.set(s, countedFor(accounts.get(s) ?? NO_ENDINGS, e, s)); pairs.set(k, pair); } };
    },
    async account(accountId) { const c = accounts.get(accountId); return c ? { ...c } : null; },
    async pair(a, b) { const c = pairs.get(key(a, b)); return c ? pairFor(c, a) : null; },
    async deleteAllForAccount(accountId) {
      accounts.delete(accountId);
      for (const k of pairs.keys()) if (k.split(' ').includes(accountId)) pairs.delete(k);
    },
  };
}
