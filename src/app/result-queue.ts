import { readResultQueue, writeResultQueue, type QueuedResult } from '../storage/account-economy';
import type { KeyValueStore } from '../storage/kv-repository';
import type { TicketClient } from './online/match-ticket';

/** Match results the server has not taken yet (#1346 T4): a finished match whose upload failed is sent later, from here. */
export interface ResultQueue {
  /** Stores a result under the signed-in account (ignored when signed out or when the ticket is queued already), then drains. */
  enqueue(e: Omit<QueuedResult, 'state' | 'accountId'>): void;
  /** Sends the signed-in account's results, one at a time; a call while a drain runs joins it. Never rejects. */
  drain(): Promise<void>;
  /** The gold estimate of the signed-in account's waiting results of one profile. */
  pending(profileId: string): number;
  /** The profile is gone: its waiting results of the signed-in account are dropped. */
  dropProfile(profileId: string): void;
}
export interface ResultQueueDeps {
  kv: KeyValueStore;
  client: Pick<TicketClient, 'submit' | 'status'>;
  account(): string | null;
  now(): number;
  schedule(ms: number, fn: () => void): void;
  /** The server booked the result of this profile. */
  onBooked(profileId: string): void;
  /** The result will never be booked (rejected, void, expired or refused): the entry is gone. */
  onNotBooked(entry: QueuedResult): void;
}

export const RETRY_FIRST_MS = 30_000;
export const RETRY_MAX_MS = 30 * 60_000;

/** What one entry did in one pass: gone for good (booked or not), moved to `pending`, or left as it is. */
type Step = 'booked' | 'dropped' | 'pending' | 'keep';

export function createResultQueue(deps: ResultQueueDeps): ResultQueue {
  const { kv, client } = deps;
  let running: Promise<void> | null = null, delay = RETRY_FIRST_MS, timerSet = false;
  const same = (a: QueuedResult, b: QueuedResult): boolean => a.accountId === b.accountId && a.ticketId === b.ticketId;
  const mine = (e: QueuedResult): boolean => e.accountId === deps.account();

  /** A queued entry: send the log. */
  async function submit(e: QueuedResult): Promise<Step> {
    const r = await client.submit(e.ticketId, e.submission);
    if (r.ok) return r.body.status === 'accepted' ? 'booked' : r.body.status === 'pending' ? 'pending' : 'dropped';
    if (r.error === 'ticket-used') return 'pending';   // an earlier send was stored: only the verdict is left to read
    if (r.status === 0 || r.status >= 500 || r.status === 429) return 'keep';
    return 'dropped';   // expired, void, closed, not found or any other refusal: no later try can change it
  }
  /** A pending entry: the log is stored, read how the ticket closed. */
  async function read(e: QueuedResult): Promise<Step> {
    const r = await client.status(e.ticketId);
    if (!r.ok) return 'keep';
    const s = r.body;
    if (s.status === 'open') return 'keep';
    if (s.status === 'settled') return s.verdict.status === 'accepted' ? 'booked' : 'dropped';
    return 'dropped';   // rejected, void, expired
  }

  function replace(e: QueuedResult, state: 'queued' | 'pending' | null): void {
    const q = readResultQueue(kv);
    q.entries = q.entries.flatMap(x => !same(x, e) ? [x] : state === null ? [] : [{ ...x, state }]);
    writeResultQueue(kv, q);
  }

  async function pass(): Promise<void> {
    let progress = false;
    for (const e of readResultQueue(kv).entries) {
      if (!mine(e)) continue;   // another account's results wait for that account
      if (deps.now() >= e.expiresAt) { replace(e, null); deps.onNotBooked(e); progress = true; continue; }
      const step = await (e.state === 'queued' ? submit(e) : read(e));
      if (!mine(e)) continue;   // the account changed while the request ran: the answer is still true, nothing else is touched
      if (step === 'keep') continue;
      progress = true;
      if (step === 'pending') { replace(e, 'pending'); continue; }
      replace(e, null);
      if (step === 'booked') deps.onBooked(e.profileId); else deps.onNotBooked(e);
    }
    if (progress) delay = RETRY_FIRST_MS;
    if (readResultQueue(kv).entries.some(mine) && !timerSet) {
      timerSet = true;
      deps.schedule(delay, () => { timerSet = false; void drain(); });
      delay = Math.min(delay * 2, RETRY_MAX_MS);
    }
  }
  /** A result queued while a pass runs is not in that pass's snapshot: one more pass follows. */
  let again = false;
  async function loop(): Promise<void> {
    do { again = false; await pass().catch(() => undefined); } while (again);
  }
  function drain(): Promise<void> {
    if (!running) running = loop().finally(() => { running = null; });
    return running;
  }

  return {
    enqueue(e) {
      const accountId = deps.account();
      if (accountId === null) return;
      const q = readResultQueue(kv);
      if (!q.entries.some(x => x.accountId === accountId && x.ticketId === e.ticketId)) {
        q.entries.push({ ...e, accountId, state: 'queued' });
        writeResultQueue(kv, q);
      }
      if (running) again = true;
      void drain();
    },
    drain,
    pending: profileId => readResultQueue(kv).entries.reduce((n, e) => (mine(e) && e.profileId === profileId ? n + e.estimate.gold : n), 0),
    dropProfile(profileId) {
      const q = readResultQueue(kv);
      q.entries = q.entries.filter(e => !(mine(e) && e.profileId === profileId));
      writeResultQueue(kv, q);
    },
  };
}
