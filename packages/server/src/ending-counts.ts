import type { EndingLimits } from './match-endings';
import type { StoredTicket, TicketPatch } from './match-store';

/**
 * Non-normal online endings per account and per pair of accounts (#1339, design note 2026-11-15, 9.10 rule 25). Two accounts
 * that fabricate results together can settle any online result (threat J); what they leave behind is a run of endings an
 * honest pair seldom produces. Every closing of an online ticket with two seats and a closing record is counted once, in the
 * transaction (memory: the write) that closes it: one row per account and one per pair, counters only, so storage stays bounded
 * by the number of accounts and pairs, never by the number of tickets.
 */
export const SUSPECT_KINDS = ['diverged', 'interrupted', 'unconfirmed', 'one-receipt', 'departure'] as const;
export type SuspectKind = typeof SUSPECT_KINDS[number];
/** What one closing counts as: a suspect kind, or `other` (a normal or AFK settlement). */
export type EndingKind = SuspectKind | 'other';

export interface EndingCounts {
  /** Every counted closing, the suspect ones included. */
  endings: number;
  diverged: number;
  interrupted: number;
  unconfirmed: number;
  /** One-receipt wins (R3, R4). */
  oneReceipt: number;
  /** Departure wins (R5). */
  departure: number;
  /** The counted closings of ranked tickets, and how many of them were suspect: what the rule judges. */
  ranked: number;
  rankedSuspect: number;
}
export const NO_ENDINGS: EndingCounts = { endings: 0, diverged: 0, interrupted: 0, unconfirmed: 0, oneReceipt: 0, departure: 0, ranked: 0, rankedSuspect: 0 };

const FIELD: Record<SuspectKind, Exclude<keyof EndingCounts, 'endings' | 'ranked' | 'rankedSuspect'>> = { diverged: 'diverged', interrupted: 'interrupted', unconfirmed: 'unconfirmed', 'one-receipt': 'oneReceipt', departure: 'departure' };
const isSuspect = (k: string | undefined | null): k is SuspectKind => (SUSPECT_KINDS as readonly string[]).includes(k ?? '');

/**
 * The kind `p` closes `t` with; null when it counts nothing: a step that closes nothing, a local or unjoined ticket, a closing
 * without a closing record (the ranked queue's void of a ticket that never started, `voidOpen`), or a void without a result that
 * is not suspect (`version`, `unattested`, `untouched`, `simultaneous`): a pair could make those cheaply, without playing, and
 * dilute its share. The kind is read from what the ticket row stores anyway (status, reason, the result's ending), so no ticket
 * column is added.
 */
export function endingKind(t: StoredTicket, p: TicketPatch): EndingKind | null {
  if (!p.status || !p.closing || t.mode !== 'online' || t.opponentAccountId === null || t.opponentAccountId === t.accountId) return null;
  if (p.status === 'void') return isSuspect(p.reason) ? p.reason : null;
  return isSuspect(p.result?.ending) ? p.result.ending : 'other';
}

/** `c` with one more closing of `kind`, of a ranked ticket when `ranked`. */
export const counted = (c: EndingCounts, kind: EndingKind, ranked: boolean): EndingCounts => {
  const next = { ...c, endings: c.endings + 1 };
  if (kind !== 'other') next[FIELD[kind]]++;
  if (ranked) { next.ranked++; if (kind !== 'other') next.rankedSuspect++; }
  return next;
};
export const suspectOf = (c: EndingCounts): number => c.diverged + c.interrupted + c.unconfirmed + c.oneReceipt + c.departure;

/** The thresholds of the rule; they live in the ending limits (`DEFAULT_ENDINGS`, overridable per deployment), not here. */
export type SuspectRule = Pick<EndingLimits, 'suspectMin' | 'suspectShare'>;
/**
 * AC-2: a pair is suspicious once at least `suspectMin` of its ranked endings are suspect and they make up at least
 * `suspectShare` of its ranked endings. Ranked only: unranked games between the two (a room code they choose) cannot dilute it.
 */
export const suspectPair = (c: EndingCounts, rule: SuspectRule): boolean =>
  c.rankedSuspect >= rule.suspectMin && c.rankedSuspect >= rule.suspectShare * c.ranked;
/** The reason a ranked result between the pair changes no Elo (logged as `rating-unchanged`), or null; `pair` is the count with this closing. */
export const heldPair = (pair: EndingCounts | null, rule: SuspectRule): string | null => (pair && suspectPair(pair, rule) ? 'suspect-pair' : null);

/** The pair's key: both account ids, the lower first (the PostgreSQL row's primary key and its lock order). */
export const pairOf = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

/** Read side (the server's own; no route reads it yet). */
export interface EndingCountStore {
  account(accountId: string): Promise<EndingCounts | null>;
  pair(a: string, b: string): Promise<EndingCounts | null>;
  /** Called inside the account-deletion purge (the PostgreSQL rows also go with the account row). */
  deleteAllForAccount(accountId: string): Promise<void>;
}
/** The memory match store's write: the pair's counts with this closing, and `commit` to store them once the step cannot fail. */
export interface EndingCounter { count(t: StoredTicket, kind: EndingKind): { pair: EndingCounts; commit: () => void } }

/** In-memory twin of `pgEndingCountStore`. */
export function memoryEndingCounts(): EndingCountStore & EndingCounter {
  const accounts = new Map<string, EndingCounts>(), pairs = new Map<string, EndingCounts>();
  const key = (a: string, b: string): string => pairOf(a, b).join(' ');
  return {
    count(t, kind) {
      const a = t.accountId, b = t.opponentAccountId!, k = key(a, b), pair = counted(pairs.get(k) ?? NO_ENDINGS, kind, t.ranked);
      return { pair: { ...pair }, commit: () => { for (const s of [a, b]) accounts.set(s, counted(accounts.get(s) ?? NO_ENDINGS, kind, t.ranked)); pairs.set(k, pair); } };
    },
    async account(accountId) { const c = accounts.get(accountId); return c ? { ...c } : null; },
    async pair(a, b) { const c = pairs.get(key(a, b)); return c ? { ...c } : null; },
    async deleteAllForAccount(accountId) {
      accounts.delete(accountId);
      for (const k of pairs.keys()) if (k.split(' ').includes(accountId)) pairs.delete(k);
    },
  };
}
