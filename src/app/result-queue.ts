import { readResultQueue, writeResultQueue, type QueuedResult } from '../storage/account-economy';
import type { KeyValueStore } from '../storage/kv-repository';
import type { TicketClient } from './online/match-ticket';
import { uploadOutcome, type UploadOutcome } from './match-upload';

/** Match results the server has not taken yet (#1346 T4): a finished match whose upload failed is sent later, from here. */
export interface ResultQueue {
  /**
   * Stores a result under the account that held the seat when the match began (`e.accountId`, captured then: a sign-out or an
   * account switch since does not move it), then drains. A ticket queued already is ignored. A result the queue cannot hold
   * (its account's places are full, the bytes are full of its own, or the store refused the write) gets one direct send; only
   * when that fails is it reported through `onNotBooked`, never lost silently.
   */
  enqueue(e: Omit<QueuedResult, 'state'>): void;
  /** Sends the signed-in account's results, one at a time; a call while a drain runs joins it. Never rejects. */
  drain(): Promise<void>;
  /** The gold estimate of the signed-in account's waiting results of one profile. */
  pending(profileId: string): number;
  /** The profile is gone: remove its effects, retaining tickets with another participant. */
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
  /** The result will never be booked (rejected, void, expired, refused, or not storable on this device): the entry is gone. */
  onNotBooked(entry: QueuedResult): void;
}

export const RETRY_FIRST_MS = 30_000;
export const RETRY_MAX_MS = 30 * 60_000;
/** At most this many waiting results per account on the device: the server's open ticket limit per account. */
export const MAX_QUEUE_ENTRIES = 20;
/** At most this many characters of the stored queue: a log is up to 1 MiB, and the saves share the browser's storage. */
export const MAX_QUEUE_BYTES = 2_000_000;

/** What one entry did in one pass: gone for good (booked or not), moved to `pending`, or left as it is. */
type Step = 'booked' | 'dropped' | 'pending' | 'keep';
/** The queue's step per upload outcome (`match-upload.ts`): a transient failure waits for the next pass, a final one is gone. */
const QUEUE_STEP: Record<UploadOutcome, Step> = { booked: 'booked', stored: 'pending', transient: 'keep', final: 'dropped' };

export function createResultQueue(deps: ResultQueueDeps): ResultQueue {
  const { kv, client } = deps;
  let running: Promise<void> | null = null, delay = RETRY_FIRST_MS, timerSet = false;
  const same = (a: QueuedResult, b: QueuedResult): boolean => a.accountId === b.accountId && a.ticketId === b.ticketId;
  const mine = (e: QueuedResult): boolean => e.accountId === deps.account();

  /** A queued entry: send the log. A stored log (pending, or `ticket-used`) leaves only its verdict to read. */
  async function submit(e: QueuedResult): Promise<Step> {
    return QUEUE_STEP[uploadOutcome(await client.submit(e.ticketId, e.submission))];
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
  /** Expired entries of other accounts go without a word: their ticket is closed, and that account may never sign in here again. */
  function evicted(entries: QueuedResult[]): QueuedResult[] {
    const now = deps.now();
    return entries.filter(x => mine(x) || now < x.expiresAt);
  }

  async function pass(): Promise<void> {
    let progress = false;
    const q = readResultQueue(kv), kept = evicted(q.entries);
    if (kept.length < q.entries.length) writeResultQueue(kv, { version: 1, entries: kept });
    for (const snapshot of readResultQueue(kv).entries) {
      const e = readResultQueue(kv).entries.find(x => same(x, snapshot));
      if (!e) continue;
      if (!mine(e)) continue;   // another account's results wait for that account
      if (deps.now() >= e.expiresAt) { replace(e, null); deps.onNotBooked(e); progress = true; continue; }
      const step = await (e.state === 'queued' ? submit(e) : read(e));
      if (!mine(e)) continue;   // the account changed while the request ran: the answer is still true, nothing else is touched
      if (step === 'keep') continue;
      progress = true;
      if (step === 'pending') { replace(e, 'pending'); continue; }
      // Participants may have been removed while the request ran. Only those still waiting receive its effects.
      const current = readResultQueue(kv).entries.find(x => same(x, e));
      if (!current) continue;
      replace(current, null);
      if (step === 'booked') current.participants.forEach(p => deps.onBooked(p.profileId)); else deps.onNotBooked(current);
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
    return Promise.all([running, direct]).then(() => undefined);
  }

  const size = (entries: QueuedResult[]): number => JSON.stringify({ version: 1, entries }).length;
  /**
   * The queue with `entry` added, or null when it cannot hold it. The count is per account, so other accounts' waiting results
   * never take the signed-in account's places. Over the byte bound, other accounts' entries go first, the one that expires first
   * first; only then is `entry` refused.
   */
  function room(entries: QueuedResult[], entry: QueuedResult): QueuedResult[] | null {
    if (entries.filter(x => x.accountId === entry.accountId).length >= MAX_QUEUE_ENTRIES) return null;
    let next = [...entries, entry];
    while (size(next) > MAX_QUEUE_BYTES) {
      const others = next.filter(x => x.accountId !== entry.accountId);
      if (!others.length) return null;
      const oldest = others.reduce((o, x) => (x.expiresAt < o.expiresAt ? x : o));
      next = next.filter(x => x !== oldest);
    }
    return next;
  }
  /** Direct sends of results the queue could not keep; `drain` waits for them too. */
  let direct: Promise<void> = Promise.resolve();
  const directEntries = new Set<QueuedResult>();
  /**
   * A result the queue cannot keep gets one send of its own before it counts as not booked. A stored log (202 or `ticket-used`)
   * counts as booked: the server settles it without this device. Another account's result is never sent under this session.
   */
  function lastTry(entry: QueuedResult): void {
    directEntries.add(entry);
    direct = direct.then(async () => {
      const step: Step = mine(entry) && entry.participants.length ? await submit(entry).catch((): Step => 'keep') : 'dropped';
      directEntries.delete(entry);
      if (!entry.participants.length) return;
      if ((step === 'booked' || step === 'pending') && mine(entry)) entry.participants.forEach(p => deps.onBooked(p.profileId));
      else if (step !== 'booked' && step !== 'pending') deps.onNotBooked(entry);
    });
  }

  return {
    enqueue(e) {
      const entry: QueuedResult = { ...e, participants: e.participants.filter((p, i, all) => all.findIndex(x => x.profileId === p.profileId) === i), state: 'queued' };
      if (!entry.participants.length) return;
      const q = readResultQueue(kv);
      if (q.entries.some(x => same(x, entry)) || [...directEntries].some(x => same(x, entry))) return;
      const next = room(evicted(q.entries), entry);
      if (!next || !writeResultQueue(kv, { version: 1, entries: next })) { lastTry(entry); return; }
      if (running) again = true;
      void drain();
    },
    drain,
    pending: profileId => readResultQueue(kv).entries.reduce((n, e) => n + (mine(e) ? e.participants.find(p => p.profileId === profileId)?.estimate.gold ?? 0 : 0), 0),
    dropProfile(profileId) {
      const q = readResultQueue(kv);
      for (const e of [...q.entries, ...directEntries]) if (mine(e)) e.participants = e.participants.filter(p => p.profileId !== profileId);
      q.entries = q.entries.filter(e => e.participants.length);
      writeResultQueue(kv, q);
    },
  };
}
