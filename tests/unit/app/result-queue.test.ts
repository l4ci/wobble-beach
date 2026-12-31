import { describe, expect, it, vi } from 'vitest';
import type { MatchVerdict, MatchTicketStatus } from '@wobble/shared/protocol';
import type { Reply } from '../../../src/app/online/match-ticket';
import { failure } from './ticket-reply';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { KEYS } from '../../../src/storage/keys';
import { readResultQueue, type QueuedResult } from '../../../src/storage/account-economy';
import { createResultQueue, GIVE_UP_KEEP_MS, MAX_QUEUE_BYTES, MAX_QUEUE_ENTRIES } from '../../../src/app/result-queue';
import { economyRig, fetchVia, type Held } from './economy-rig';

// The offline result queue of #1346 against the real match routes: a finished bot match whose upload failed is sent later, once.
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
type Rig = Awaited<ReturnType<typeof economyRig>>;

async function setup() {
  const r = await economyRig({ economyLive: true });
  const a = await r.account('queue', 'p1');
  const t = await r.ticketAndLog(a, 'p1');
  const entry = { accountId: a.id, ticketId: t.ticket.id, submission: t.submission, expiresAt: t.ticket.expiresAt, participants: [{ profileId: 'p1', estimate: { gold: 30, xp: 20 } }] };
  return { r, a, t, entry };
}
/** A queue on `kv` whose client sees `fault` (per request), and the book of everything it did. */
function queueOf(r: Rig, a: Held, kv: KeyValueStore, over: { fail?(url: string, method: string): 'before' | 'after' | null; account?: () => string | null } = {}) {
  const booked: string[] = [], notBooked: QueuedResult[] = [], timers: { ms: number; fn: () => void }[] = [], sent: string[] = [];
  const client = r.client(a, fetchVia(r.app, a, { fail: (u, m) => { if (m === 'POST' || u.includes('/tickets/')) sent.push(`${m} ${u}`); return over.fail?.(u, m) ?? null; } }));
  const queue = createResultQueue({
    kv, client, account: over.account ?? (() => a.id), now: r.now, schedule: (ms, fn) => { timers.push({ ms, fn }); },
    onBooked: id => booked.push(id), onNotBooked: e => notBooked.push(e),
  });
  return { queue, booked, notBooked, timers, sent };
}
const matchRows = async (r: Rig, a: Held) => (await r.ledgerRows(a)).filter(e => e.source === 'match');

describe('result queue', () => {
  it('a result whose upload failed twice is booked once after a reload', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    const first = queueOf(r, a, kv, { fail: () => 'before' });
    first.queue.enqueue(entry);
    await first.queue.drain();
    expect(await matchRows(r, a)).toHaveLength(0);
    expect(first.timers).toHaveLength(1);
    await first.queue.drain();
    expect(first.booked).toEqual([]);
    expect(readResultQueue(kv).entries).toHaveLength(1);
    // The page reloads: a new queue on the same store sends it.
    const second = queueOf(r, a, kv);
    await second.queue.drain();
    expect(await matchRows(r, a), 'expected 1 ledger row').toHaveLength(1);
    expect(second.booked).toEqual(['p1']);
    expect(readResultQueue(kv).entries).toEqual([]);
    expect(second.queue.pending('p1')).toBe(0);
  });

  it('a reply lost after the server booked the result books it once: the retry reads the ticket', async () => {
    const { r, a, entry } = await setup();
    let lost = true;
    const kv = memory();
    const q = queueOf(r, a, kv, { fail: (u, m) => { if (m === 'POST' && u.endsWith('/result') && lost) { lost = false; return 'after'; } return null; } });
    q.queue.enqueue(entry);
    await q.queue.drain();
    expect(await matchRows(r, a)).toHaveLength(1);
    expect(q.booked).toEqual([]);
    await q.queue.drain();
    expect(await matchRows(r, a)).toHaveLength(1);
    expect(q.booked).toEqual(['p1']);
    expect(q.notBooked).toEqual([]);
    expect(readResultQueue(kv).entries).toEqual([]);
  });

  it('a result that expires offline is dropped and reported once', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    const q = queueOf(r, a, kv, { fail: () => 'before' });
    q.queue.enqueue(entry);
    await q.queue.drain();
    r.advance(25 * 60 * 60 * 1000);
    const later = queueOf(r, a, kv);
    await later.queue.drain();
    await later.queue.drain();
    expect(later.notBooked.map(e => e.ticketId)).toEqual([entry.ticketId]);
    expect(later.booked).toEqual([]);
    expect(later.sent).toEqual([]);
    expect(readResultQueue(kv).entries).toEqual([]);
    expect(await matchRows(r, a)).toHaveLength(0);
  });

  it('signed out it sends nothing but keeps a result under the account the seat captured; the same account signing in again drains', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    let who: string | null = a.id;
    const q = queueOf(r, a, kv, { account: () => who, fail: () => 'before' });
    q.queue.enqueue(entry);
    await q.queue.drain();
    who = null;
    const sentBefore = q.sent.length;
    // The match began signed in and ended after a sign-out: the result still belongs to that account.
    const second = await r.ticketAndLog(a, 'p1');
    q.queue.enqueue({ ...entry, ticketId: second.ticket.id, submission: second.submission, expiresAt: second.ticket.expiresAt });
    await q.queue.drain();
    expect(q.sent.length).toBe(sentBefore);
    expect(readResultQueue(kv).entries.map(e => [e.accountId, e.ticketId]), 'expected the result kept for its account').toEqual([[a.id, entry.ticketId], [a.id, second.ticket.id]]);
    expect(q.queue.pending('p1')).toBe(0);
    expect(q.notBooked).toEqual([]);
    who = a.id;
    const again = queueOf(r, a, kv, { account: () => who });
    await again.queue.drain();
    expect(again.booked).toEqual(['p1', 'p1']);
    expect(await matchRows(r, a)).toHaveLength(2);
  });

  it('never sends the entries of another account', async () => {
    const { r, a, entry } = await setup();
    const b = await r.account('queue-b', 'p1');
    const kv = memory();
    const mine = queueOf(r, a, kv, { fail: () => 'before' });
    mine.queue.enqueue(entry);
    await mine.queue.drain();
    const other = queueOf(r, b, kv);
    await other.queue.drain();
    expect(other.sent).toEqual([]);
    expect(other.queue.pending('p1')).toBe(0);
    expect(readResultQueue(kv).entries.map(e => e.accountId)).toEqual([a.id]);
    expect(await matchRows(r, a)).toHaveLength(0);
  });

  it('evicts expired entries of other accounts; theirs never wait for a sign-in that will not come', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    const q = queueOf(r, a, kv, { fail: () => 'before' });
    q.queue.enqueue({ ...entry, accountId: 'someone-else', ticketId: 'old', expiresAt: r.now() - 1 });
    q.queue.enqueue({ ...entry, accountId: 'someone-else', ticketId: 'young', expiresAt: r.now() + 60_000 });
    expect(readResultQueue(kv).entries.map(e => e.ticketId)).toEqual(['young']);
    q.queue.enqueue(entry);
    await q.queue.drain();
    expect(readResultQueue(kv).entries.map(e => e.ticketId)).toEqual(['young', entry.ticketId]);
    r.advance(120_000);
    await q.queue.drain();
    expect(readResultQueue(kv).entries.map(e => e.ticketId), 'expected the expired foreign entry evicted').toEqual([entry.ticketId]);
    expect(q.notBooked).toEqual([]);   // another account's result is never reported here
  });

  it('a full queue (count or bytes) refuses a new result and reports it; the stored ones stay', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    const q = queueOf(r, a, kv, { fail: () => 'before' });
    for (let i = 0; i < MAX_QUEUE_ENTRIES; i++) q.queue.enqueue({ ...entry, ticketId: `t${i}` });
    q.queue.enqueue({ ...entry, ticketId: 'one-too-many' });
    await q.queue.drain();
    expect(readResultQueue(kv).entries).toHaveLength(MAX_QUEUE_ENTRIES);
    expect(q.notBooked.map(e => e.ticketId), 'expected the refused result reported').toEqual(['one-too-many']);
    const big = memory(), b = queueOf(r, a, big, { fail: () => 'before' });
    b.queue.enqueue(entry);
    b.queue.enqueue({ ...entry, ticketId: 'huge', submission: { ...entry.submission, body: 'x'.repeat(MAX_QUEUE_BYTES) } });
    await b.queue.drain();
    expect(readResultQueue(big).entries.map(e => e.ticketId)).toEqual([entry.ticketId]);
    expect(b.notBooked.map(e => e.ticketId)).toEqual(['huge']);
  });

  it('other accounts\' waiting results never make room short for the signed-in account: the count is per account, bytes evict theirs first', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    const q = queueOf(r, a, kv, { fail: () => 'before' });
    for (let i = 0; i < MAX_QUEUE_ENTRIES; i++) q.queue.enqueue({ ...entry, accountId: 'other', ticketId: `o${i}`, expiresAt: r.now() + 60_000 + i });
    q.queue.enqueue(entry);
    await q.queue.drain();   // a refused entry is reported only after its direct send
    expect(q.notBooked, 'expected room for the signed-in account').toEqual([]);
    expect(readResultQueue(kv).entries.filter(e => e.accountId === a.id)).toHaveLength(1);
    // Bytes: another account's oldest waiting result goes before the signed-in account's new one is refused.
    const big = memory(), b = queueOf(r, a, big, { fail: () => 'before' });
    const half = 'x'.repeat(MAX_QUEUE_BYTES / 2);
    b.queue.enqueue({ ...entry, accountId: 'other', ticketId: 'old', expiresAt: r.now() + 1_000, submission: { ...entry.submission, body: half } });
    b.queue.enqueue({ ...entry, accountId: 'other', ticketId: 'young', expiresAt: r.now() + 2_000, submission: { ...entry.submission, body: half.slice(1000) } });
    b.queue.enqueue({ ...entry, ticketId: 'mine', submission: { ...entry.submission, body: 'x'.repeat(2000) } });
    await b.queue.drain();
    expect(b.notBooked).toEqual([]);
    expect(readResultQueue(big).entries.map(e => e.ticketId), 'expected the other account\'s oldest evicted').toEqual(['young', 'mine']);
  });

  it('a result the queue cannot keep gets one direct send before it counts as not booked', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    const full: KeyValueStore = { ...kv, set: () => { throw new DOMException('quota', 'QuotaExceededError'); } };
    const q = queueOf(r, a, full);
    q.queue.enqueue(entry);
    await q.queue.drain();
    expect(await matchRows(r, a), 'expected the direct send to book the result').toHaveLength(1);
    expect(q.booked).toEqual(['p1']);
    expect(q.notBooked).toEqual([]);
  });

  it('a store that refuses the write reports the result at once instead of losing it silently', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    const full: KeyValueStore = { ...kv, set: () => { throw new DOMException('quota', 'QuotaExceededError'); } };
    const q = queueOf(r, a, full, { fail: () => 'before' });
    expect(() => q.queue.enqueue(entry)).not.toThrow();
    await q.queue.drain();
    expect(q.notBooked.map(e => e.ticketId), 'expected the unsaved result reported').toEqual([entry.ticketId]);
    expect(q.sent).toHaveLength(1);   // the one direct send, which failed
  });

  it('the retry timer doubles from 30 s to 30 min and starts again after progress', async () => {
    const { r, a, entry } = await setup();
    const kv = memory();
    let down = true;
    const q = queueOf(r, a, kv, { fail: () => (down ? 'before' : null) });
    q.queue.enqueue(entry);
    await q.queue.drain();
    for (let i = 0; i < 8; i++) { const t = q.timers.at(-1)!; t.fn(); await q.queue.drain(); }
    expect(q.timers.map(t => t.ms / 1000)).toEqual([30, 60, 120, 240, 480, 960, 1800, 1800, 1800]);
    down = false;
    q.timers.at(-1)!.fn();
    await q.queue.drain();
    expect(q.booked).toEqual(['p1']);
    expect(q.timers).toHaveLength(9);
    // A second result: progress reset the delay.
    down = true;
    q.queue.enqueue({ ...entry, ticketId: 'later' });
    await q.queue.drain();
    expect(q.timers.at(-1)!.ms).toBe(30_000);
    expect(KEYS.results).toBe('bv.results.v1');
  });
});

// Controlled remote replies, with the real device store and queue, cover the shared-ticket cardinality.
const ACCEPTED = { ok: true, status: 200, body: { status: 'accepted', result: {
  ticketId: 'local', mode: '2p', version: 'v', winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]],
  smashes: [0, 0], ticks: 90, playSeconds: 1, checksum: 1,
} } } satisfies Reply<MatchVerdict>;
const localEntry = {
  accountId: 'a', ticketId: 'local', submission: { length: 1, body: 'AAAA', checksum: 1 }, expiresAt: 1000,
  participants: [{ profileId: 'p1', estimate: { gold: 30, xp: 20 } }, { profileId: 'p2', estimate: { gold: 10, xp: 5 } }],
};
function localQueue(over: { now?: () => number; kv?: KeyValueStore; submit?: () => Promise<Reply<MatchVerdict>>; status?: () => Promise<Reply<MatchTicketStatus>>; account?: () => string | null } = {}) {
  const kv = over.kv ?? memory(), booked: string[] = [], notBooked: QueuedResult[] = [], careerWon = vi.fn();
  const submit = vi.fn(over.submit ?? (async () => failure(503, 'busy'))), status = vi.fn(over.status ?? (async () => failure(503, 'busy')));
  const queue = createResultQueue({ kv, client: { submit, status }, account: over.account ?? (() => 'a'), now: over.now ?? (() => 0), schedule: () => undefined,
    onBooked: id => booked.push(id), onNotBooked: e => notBooked.push(e), careerWon });
  return { kv, queue, booked, notBooked, submit, status, careerWon };
}

describe('one queued local ticket owns its participants', () => {
  it('logs an error while sending and still tries again (#3165)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const kv = memory(), timers: Array<() => void> = [], booked: string[] = [], boom = new Error('boom');
    const submit = vi.fn(async (): Promise<Reply<MatchVerdict>> => ACCEPTED).mockRejectedValueOnce(boom);
    const queue = createResultQueue({ kv, client: { submit, status: async () => failure(503, 'busy') }, account: () => 'a', now: () => 0,
      schedule: (_ms, run) => { timers.push(run); }, onBooked: id => booked.push(id), onNotBooked: () => undefined, careerWon: () => undefined });
    queue.enqueue(localEntry);
    await queue.drain();
    expect(warn).toHaveBeenCalledWith('Sending match results failed', boom);
    expect(timers).toHaveLength(1);
    timers[0]!();
    await queue.drain();
    expect(booked).toEqual(['p1', 'p2']);
    warn.mockRestore();
  });

  it('sends a result again that the server holds back as busy, and reports nothing to the player', async () => {
    const kv = memory();
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: [{
      accountId: 'a', ticketId: 'local', profileId: 'p1', estimate: { gold: 30, xp: 20 },
      submission: { length: 1, body: 'AAAA', checksum: 1 }, expiresAt: 1000, state: 'queued',
    }] }));
    let busy = true;
    const q = localQueue({ kv, submit: async () => busy ? failure(503, 'verifier-busy') : ACCEPTED });
    await q.queue.drain();
    expect([q.queue.pending('p1'), q.booked, q.notBooked]).toEqual([30, [], []]);
    busy = false;
    await q.queue.drain();
    expect([q.queue.pending('p1'), q.booked, q.notBooked]).toEqual([0, ['p1'], []]);
    expect(q.submit).toHaveBeenCalledTimes(2);
  });

  it.each(['queued', 'pending'] as const)('drains an old-format %s entry with its pending estimate and booking effect', async state => {
    const kv = memory();
    kv.set(KEYS.results, JSON.stringify({ version: 1, entries: [{
      accountId: 'a', ticketId: 'local', profileId: 'p1', estimate: { gold: 30, xp: 20 },
      submission: { length: 1, body: 'AAAA', checksum: 1 }, expiresAt: 1000, state,
    }] }));
    const q = localQueue({ kv, submit: async () => ACCEPTED,
      status: async () => ({ ok: true, status: 200, body: { status: 'settled', verdict: ACCEPTED.body } }) });
    expect(q.queue.pending('p1')).toBe(30);
    await q.queue.drain(); await q.queue.drain();
    expect(q.queue.pending('p1')).toBe(0); expect(q.booked).toEqual(['p1']); expect(q.notBooked).toEqual([]);
    expect(q.submit).toHaveBeenCalledTimes(state === 'queued' ? 1 : 0);
    expect(q.status).toHaveBeenCalledTimes(state === 'pending' ? 1 : 0);
    expect(readResultQueue(kv).entries).toEqual([]);
  });

  it('keeps a bot give-up past its ticket for the stated time and sends it then; every other log ends with its ticket (#2683)', async () => {
    let now = 5000, online = false;
    const q = localQueue({ now: () => now, submit: async () => online ? ACCEPTED : failure(0, 'offline') });
    const giveUp = { ...localEntry, submission: { ...localEntry.submission, giveUp: { seat: 0 as const } } };   // its ticket expired at 1000
    q.queue.enqueue({ ...localEntry, ticketId: 'finished' });
    q.queue.enqueue({ ...giveUp, ticketId: 'tournament' });   // a give-up the server takes only before the expiry
    q.queue.enqueue({ ...giveUp, lateGiveUp: true });
    await q.queue.drain();
    expect(q.notBooked.map(e => e.ticketId)).toEqual(['finished', 'tournament']);
    expect(readResultQueue(q.kv).entries).toMatchObject([{ ticketId: 'local', expiresAt: 1000, keepUntil: 5000 + GIVE_UP_KEEP_MS }]);
    expect(q.queue.pending('p1')).toBe(30);
    now += GIVE_UP_KEEP_MS - 1; online = true;
    await q.queue.drain();
    expect(q.booked).toEqual(['p1', 'p2']);
    // not sent in that time: gone, and reported
    online = false; q.queue.enqueue({ ...giveUp, lateGiveUp: true });
    await q.queue.drain();
    now += GIVE_UP_KEEP_MS; await q.queue.drain();
    expect(readResultQueue(q.kv).entries).toEqual([]);
    expect(q.notBooked.map(e => e.ticketId)).toEqual(['finished', 'tournament', 'local']);
  });

  it('a full store drops the other account\'s result whose ticket ends first, also when that is a kept give-up (#2683)', async () => {
    const q = localQueue(), half = 'x'.repeat(MAX_QUEUE_BYTES / 2);
    const other = { ...localEntry, accountId: 'other' }, body = (b: string) => ({ ...localEntry.submission, body: b });
    q.queue.enqueue({ ...other, ticketId: 'give-up', submission: { ...body(half), giveUp: { seat: 0 as const } }, lateGiveUp: true });
    q.queue.enqueue({ ...other, ticketId: 'finished', expiresAt: 2000, submission: body(half.slice(1000)) });
    q.queue.enqueue({ ...localEntry, ticketId: 'mine', submission: body('x'.repeat(2000)) });
    await q.queue.drain();
    expect(readResultQueue(q.kv).entries.map(e => e.ticketId)).toEqual(['finished', 'mine']);
  });

  it('includes rollback compatibility fields in the storage byte limit', async () => {
    const overhead = JSON.stringify({ version: 1, entries: [{ ...localEntry, state: 'queued', submission: { ...localEntry.submission, body: '' } }] }).length;
    const q = localQueue();
    q.queue.enqueue({ ...localEntry, submission: { ...localEntry.submission, body: 'x'.repeat(MAX_QUEUE_BYTES - overhead) } });
    await q.queue.drain();
    expect(q.kv.get(KEYS.results)?.length ?? 0).toBeLessThanOrEqual(MAX_QUEUE_BYTES);
    expect(readResultQueue(q.kv).entries).toHaveLength(0);
    expect(q.submit).toHaveBeenCalledTimes(1); expect(q.notBooked).toHaveLength(1);
  });

  it.each(['pending', 'ticket-used'])('duplicate handovers retain one estimate per participant and one upload; %s then completes both once by verdict', async reply => {
    const q = localQueue({ submit: async () => reply === 'pending' ? { ok: true, status: 202, body: { status: 'pending' } } : failure(409, 'ticket-used'),
      status: async () => ({ ok: true, status: 200, body: { status: 'settled', verdict: ACCEPTED.body } }) });
    q.queue.enqueue({ ...localEntry, participants: [...localEntry.participants, localEntry.participants[0]!] });
    q.queue.enqueue(localEntry);
    await q.queue.drain();
    expect(q.queue.pending('p1')).toBe(30); expect(q.queue.pending('p2')).toBe(10);
    expect(q.submit).toHaveBeenCalledTimes(1); expect(q.booked).toEqual([]);
    q.queue.enqueue(localEntry); // even a repeat after storage must not restart upload or verdict polling
    expect(q.status).not.toHaveBeenCalled();
    await q.queue.drain(); await q.queue.drain();
    expect(q.submit).toHaveBeenCalledTimes(1); expect(q.status).toHaveBeenCalledTimes(1);
    expect(q.booked).toEqual(['p1', 'p2']); expect(readResultQueue(q.kv).entries).toEqual([]);
  });

  it.each(['p1', 'p2'])('removing %s keeps the other estimate and retry through reload; removing the last removes the ticket', async id => {
    const first = localQueue(); first.queue.enqueue(localEntry); await first.queue.drain();
    first.queue.dropProfile(id);
    const other = id === 'p1' ? 'p2' : 'p1', gold = other === 'p1' ? 30 : 10;
    const next = localQueue({ kv: first.kv, submit: async () => ACCEPTED });
    expect(next.queue.pending(id)).toBe(0); expect(next.queue.pending(other)).toBe(gold);
    expect(readResultQueue(first.kv).entries).toHaveLength(1);
    await next.queue.drain(); expect(next.booked).toEqual([other]);
    const removed = localQueue(); removed.queue.enqueue(localEntry); await removed.queue.drain();
    removed.queue.dropProfile(id); removed.queue.dropProfile(other);
    await removed.queue.drain();
    expect(removed.submit).toHaveBeenCalledTimes(1); expect(readResultQueue(removed.kv).entries).toEqual([]);
    expect(removed.booked).toEqual([]); expect(removed.notBooked).toEqual([]);
  });

  it.each(['p1', 'p2', 'both'])('removing %s while the upload is in flight suppresses its completion effects', async id => {
    let answer!: (r: Reply<MatchVerdict>) => void;
    const q = localQueue({ submit: () => new Promise(resolve => { answer = resolve; }) });
    q.queue.enqueue(localEntry);
    if (id === 'both') { q.queue.dropProfile('p1'); q.queue.dropProfile('p2'); } else q.queue.dropProfile(id);
    answer(ACCEPTED); await q.queue.drain();
    expect(q.booked).toEqual(id === 'both' ? [] : [id === 'p1' ? 'p2' : 'p1']);
    expect(q.notBooked).toEqual([]); expect(readResultQueue(q.kv).entries).toEqual([]);
  });

  it('a change of account during upload leaves the ticket and its participants for its owner', async () => {
    let who = 'a', answer!: (r: Reply<MatchVerdict>) => void;
    const q = localQueue({ account: () => who, submit: () => new Promise(resolve => { answer = resolve; }) });
    q.queue.enqueue(localEntry); who = 'b'; answer(ACCEPTED); await q.queue.drain();
    expect(q.booked).toEqual([]); expect(q.queue.pending('p1')).toBe(0);
    expect(readResultQueue(q.kv).entries[0]?.participants).toEqual(localEntry.participants);
    who = 'a'; expect(q.queue.pending('p2')).toBe(10);
  });

  it('a refused store gives duplicate handovers one fallback send and refreshes both participants', async () => {
    const q = localQueue({ kv: { ...memory(), set: () => { throw new Error('full'); } }, submit: async () => ACCEPTED });
    q.queue.enqueue(localEntry); q.queue.enqueue(localEntry); await q.queue.drain();
    expect(q.submit).toHaveBeenCalledTimes(1); expect(q.booked).toEqual(['p1', 'p2']); expect(q.notBooked).toEqual([]);
  });

  it('a participant removed during the fallback send receives no completion effect', async () => {
    let answer!: (r: Reply<MatchVerdict>) => void;
    const q = localQueue({ kv: { ...memory(), set: () => { throw new Error('full'); } },
      submit: () => new Promise(resolve => { answer = resolve; }) });
    q.queue.enqueue(localEntry); await Promise.resolve();
    q.queue.dropProfile('p1'); answer(ACCEPTED); await q.queue.drain();
    expect(q.booked).toEqual(['p2']); expect(q.notBooked).toEqual([]);
  });

  it('a fallback booked after an account switch calls neither completion callback', async () => {
    let who = 'a', answer!: (r: Reply<MatchVerdict>) => void;
    const q = localQueue({ kv: { ...memory(), set: () => { throw new Error('full'); } }, account: () => who,
      submit: () => new Promise(resolve => { answer = resolve; }) });
    q.queue.enqueue(localEntry); await Promise.resolve();
    who = 'b'; answer(ACCEPTED); await q.queue.drain();
    expect(q.submit).toHaveBeenCalledTimes(1); expect(q.booked).toEqual([]); expect(q.notBooked).toEqual([]);
  });

  it('a profile deleted during another ticket upload is never uploaded afterwards', async () => {
    let answer!: (r: Reply<MatchVerdict>) => void;
    const q = localQueue({ submit: () => new Promise(resolve => { answer = resolve; }) });
    q.queue.enqueue({ ...localEntry, ticketId: 'earlier', participants: [localEntry.participants[0]!] });
    q.queue.enqueue({ ...localEntry, participants: [localEntry.participants[1]!] });
    q.queue.dropProfile('p2'); answer(ACCEPTED); await q.queue.drain();
    expect(q.submit).toHaveBeenCalledTimes(1); expect(q.booked).toEqual(['p1']);
  });

  it.each(['rejected', 'void', 'expired'] as const)('a later %s verdict reports only remaining participants and removes the ticket', async verdict => {
    const q = localQueue({ submit: async () => ({ ok: true, status: 202, body: { status: 'pending' } }),
      status: async () => ({ ok: true, status: 200, body: verdict === 'rejected' ? { status: 'rejected', verdict: { status: 'rejected', reason: 'checksum' } }
        : verdict === 'void' ? { status: 'void', reason: 'interrupted' } : { status: 'expired' } }) });
    q.queue.enqueue(localEntry); await q.queue.drain(); q.queue.dropProfile('p1');
    await q.queue.drain(); await q.queue.drain();
    expect(q.notBooked.map(e => e.participants.map(p => p.profileId))).toEqual([['p2']]);
    expect(q.booked).toEqual([]); expect(q.queue.pending('p2')).toBe(0); expect(readResultQueue(q.kv).entries).toEqual([]);
  });
});

describe('queued career confirmations', () => {
  const career = { profileId: 'p1', opponentId: 'first-opponent' };
  const entry = { ...localEntry, career };
  it.each(['queued', 'pending'] as const)('retains career metadata across reload and confirms an accepted %s result once', async state => {
    const first = localQueue(); first.queue.enqueue({ ...entry, state }); await first.queue.drain();
    expect(readResultQueue(first.kv).entries[0]?.career).toEqual(career);
    expect(first.careerWon).not.toHaveBeenCalled();
    const second = localQueue({ kv: first.kv, submit: async () => ACCEPTED, status: async () => ({ ok: true, status: 200, body: { status: 'settled', verdict: ACCEPTED.body } }) });
    await second.queue.drain(); await second.queue.drain();
    expect(second.careerWon.mock.calls).toEqual([['p1', 'first-opponent']]);
    expect(readResultQueue(second.kv).entries).toEqual([]);
  });
  it.each([1, 'afk', 'rejected'] as const)('does not confirm an accepted loss, early ending or rejection (%s)', async outcome => {
    const q = localQueue({ submit: async () => outcome === 'rejected'
      ? { ok: true, status: 200, body: { status: 'rejected', reason: 'checksum' } }
      : { ...ACCEPTED, body: { ...ACCEPTED.body, result: { ...ACCEPTED.body.result, ...(outcome === 1 ? { winner: 1 } : { ending: outcome }) } } } });
    q.queue.enqueue(entry); await q.queue.drain();
    expect(q.careerWon).not.toHaveBeenCalled();
  });
  it.each(['account', 'deleted'] as const)('fences a response after the career profile was %s', async fence => {
    let who = 'a', answer!: (r: Reply<MatchVerdict>) => void;
    const q = localQueue({ account: () => who, submit: () => new Promise(resolve => { answer = resolve; }) });
    q.queue.enqueue(entry);
    if (fence === 'account') who = 'b'; else q.queue.dropProfile('p1');
    answer(ACCEPTED); await q.queue.drain();
    expect(q.careerWon).not.toHaveBeenCalled();
  });
  it.each([false, true])('overflow polls an already stored career log and only confirms accepted status (accepted=%s)', async accepted => {
    const q = localQueue({ kv: { ...memory(), set: () => { throw new Error('full'); } },
      status: async () => ({ ok: true, status: 200, body: accepted ? { status: 'settled', verdict: ACCEPTED.body } : { status: 'open', verdict: { status: 'pending' } } }) });
    q.queue.enqueue({ ...entry, state: 'pending' }); await q.queue.drain();
    expect(q.submit).not.toHaveBeenCalled(); expect(q.status).toHaveBeenCalledTimes(1);
    expect(q.notBooked).toEqual([]);
    expect(q.careerWon.mock.calls).toEqual(accepted ? [['p1', 'first-opponent']] : []);
  });
});
