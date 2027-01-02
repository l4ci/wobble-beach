import { expect, it } from 'vitest';
import type { MatchDeclared, MatchTicketMode, VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION, ECONOMY_VERSION } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { CommitInput, NewTicket, Outcome } from '../src/match-store';
import { DEFAULT_ENDINGS, encodeTrail, type SeatEnd } from '../src/match-endings';
import type { LedgerEntry } from '../src/ledger';
import type { DeletionIntent } from '../src/deletion-journal';

// The shadow ledger (#1343) through the match store: a booking exists exactly when a ticket closes as settled, once per
// (ticket, account, profile), whatever path closed it. Runs on memory (ledger.test.ts) and PostgreSQL (ledger.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
export const V = CANONICAL_VERSION;
export const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Grün', ball: 'ball:white' }, questPeriod: { daily: '2026-11-19', weekly: '2026-11-16' } };
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
export const ticket = (id: string, mode: MatchTicketMode, profileId: string | null, version = V): NewTicket =>
  ({ id, profileId, declared, mode, rules: { mode, custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version, issuedAt: 100, expiresAt: 10_000_000, ranked: false });
const verified = (id: string, mode: MatchTicketMode = 'bot'): VerifiedResult =>
  ({ ticketId: id, mode, version: V, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], ticks: 100, playSeconds: 2, checksum: 123 });
export const facts = (tick = 100, score: [number, number] = [15, 3], sets: [number, number] = [1, 0], checksum = 123) =>
  ({ tick, checksum, evidence: { sets, score, setScores: [[15, 3]] as [number, number][] }, smashes: [1, 2] as [number, number], playSeconds: 2, lastActive: [90, 95] as [number | null, number | null] });
export const lk = (n: number): string => { const b = Buffer.alloc(16); b.writeUInt32LE(n >>> 0); return b.toString('hex'); };
const chainOf = (links: number, base = 1000): string => Buffer.concat(Array.from({ length: links }, (_, k) => Buffer.from(lk(base + (k + 1) * 30), 'hex'))).toString('base64');
export const seatEnd = (length: number, over: Partial<SeatEnd> = {}, base = 1000): SeatEnd => ({
  at: 200, length, checksum: base + length, finished: false, end: facts(length, [15, 3], [1, 0], base + length),
  trail: encodeTrail(Array.from({ length: Math.floor(length / 30) }, (_, k) => base + (k + 1) * 30)), chain: chainOf(Math.floor(length / 30), base), events: [facts(45, [1, 0], [0, 0], 0)], ...over,
});
export const ok = (id: string, mode: MatchTicketMode = 'bot'): Outcome =>
  ({ ok: true, result: verified(id, mode), end: mode === 'online' ? seatEnd(100, { finished: true, checksum: 123, end: facts() }) : null });
const digest = (n: number) => Buffer.alloc(32, n);
export const input = (n: number, outcome: Outcome | null, over: Partial<CommitInput> = {}): CommitInput => ({ digest: digest(n), now: 200, serverVersion: V, outcome, length: 100, endings: DEFAULT_ENDINGS, ...over });
export const limits = 20;

export async function withProfile(f: Harness, proof: Harness['proof'], device: string, ...ids: string[]): Promise<void> {
  const deviceRevision = (await f.store.accounts.read(proof, device)).device.revision;
  const docs = ids.map(id => ({ key: `profile:${id}` as const, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: 100 }));
  await f.store.accounts.select(proof, device, { local: docs, accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
}
/** A second account with its own device and profile `profileId`. */
export async function opponent(f: Harness, name: string, profileId: string) {
  const proof = await f.other(), device = await f.store.createDevice(name);
  await withProfile(f, proof, device, profileId);
  return { proof, device };
}
const ofTicket = (entries: LedgerEntry[], id: string) => entries.filter(e => e.ticketId === id);
const sum = (entries: LedgerEntry[], k: 'gold' | 'xp') => entries.reduce((n, e) => n + e[k], 0);

/** Holds a device row so that a request of its account parks after taking its account row lock; the returned call lets it go. */
export type HoldDevice = (device: string) => Promise<() => Promise<void>>;

/** Holds a balance row FOR UPDATE until the returned call lets it go; `make` builds a store whose statements time out quickly (#1364). */
export interface BalanceTimeout { make: () => Promise<Harness>; holdBalance: (accountId: string, profileId: string) => Promise<() => Promise<void>> }

export function ledgerContract(name: string, make: () => Promise<Harness>, holdDevice?: HoldDevice, timeout?: BalanceTimeout): void {
  contractSuite(`1343 ${name} shadow ledger contract`, () => {
    it('2165 serial and simultaneous winning tickets pay one first-win receipt per profile', async () => {
      const f = await make();
      await withProfile(f, f.proof, f.device, 'p1');
      for (const id of ['first-a', 'first-b']) await f.store.matches.issue(f.proof, f.device, ticket(id, 'bot', 'p1'), limits);
      await Promise.all(['first-a', 'first-b'].map(id => f.store.matches.commit(f.proof, f.device, id, input(1, ok(id)))));
      await f.store.matches.commit(f.proof, f.device, 'first-a', input(1, ok('first-a')));
      expect((await f.store.ledger.entries(f.proof.accountId)).filter(e => e.source === 'first-win')).toEqual([
        expect.objectContaining({ ticketId: 'first-win', gold: 100, xp: 0, profileId: 'p1' }),
      ]);
    });

    it('2165 concurrent guest import and another seat settling a win keep one receipt and matching balance', async () => {
      const f = await make(), m = f.store.matches;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'import-race-opponent', 'p2'), id = 'import-race';
      await m.issue(f.proof, f.device, ticket(id, 'online', 'p1'), limits);
      await m.join(b.proof, b.device, id, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      await m.checkpoint(b.proof, b.device, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS);
      await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now: 300 }));
      const save = (await f.store.accounts.read(f.proof, f.device)).account!, guest = await f.store.createDevice('import-race-device');
      await Promise.all([
        f.store.accounts.select(f.proof, guest, { local: [...save.collection, { key: 'stats:p1', body: { firstWinGold: true }, updatedAt: 100 }], accountRevision: save.revision, deviceRevision: 0, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 }),
        m.status(b.proof, b.device, id, 300 + DEFAULT_ENDINGS.objectionMs, V, DEFAULT_ENDINGS),
      ]);
      expect(await m.read(f.proof, f.device, id)).toMatchObject({ status: 'settled' });
      const rows = (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.profileId === 'p1');
      expect(rows.filter(e => e.source === 'first-win')).toHaveLength(1);
      expect(await f.store.ledger.balance(f.proof.accountId, 'p1')).toMatchObject({ gold: sum(rows, 'gold'), xp: sum(rows, 'xp') });
    });

    it('2165 an opening receipt remains authoritative after later save replacement', async () => {
      const f = await make();
      await withProfile(f, f.proof, f.device, 'p1');
      const save = (await f.store.accounts.read(f.proof, f.device)).account!;
      await f.store.accounts.write(f.proof, f.device, [...save.collection, { key: 'stats:p1', body: { firstWinGold: true }, updatedAt: 100 }], save.revision, { maxDocs: 100, maxBytes: 1_000_000 });
      await f.store.cutover.open(150);
      await f.store.accounts.write(f.proof, f.device, save.collection, save.revision + 1, { maxDocs: 100, maxBytes: 1_000_000 });
      await f.store.matches.issue(f.proof, f.device, { ...ticket('opening', 'bot', 'p1'), issuedAt: 151 }, limits);
      await f.store.matches.commit(f.proof, f.device, 'opening', input(1, ok('opening')));
      expect((await f.store.ledger.entries(f.proof.accountId)).some(e => e.source === 'first-win')).toBe(false);
    });

    it('2165 ordinary shadow stats saved before result do not suppress the verified first-win row', async () => {
      const f = await make();
      await withProfile(f, f.proof, f.device, 'p1');
      const save = (await f.store.accounts.read(f.proof, f.device)).account!;
      await f.store.accounts.write(f.proof, f.device, [...save.collection, { key: 'stats:p1', body: { firstWinGold: true }, updatedAt: 100 }], save.revision, { maxDocs: 100, maxBytes: 1_000_000 });
      await f.store.matches.issue(f.proof, f.device, ticket('shadow-paid', 'bot', 'p1'), limits);
      await f.store.matches.commit(f.proof, f.device, 'shadow-paid', input(1, ok('shadow-paid')));
      expect((await f.store.ledger.entries(f.proof.accountId)).filter(e => e.source === 'first-win')).toEqual([
        expect.objectContaining({ ticketId: 'first-win', gold: 100 }),
      ]);
    });

    it('2165 a guest receipt selected into an account suppresses a second payout', async () => {
      const f = await make();
      await withProfile(f, f.proof, f.device, 'p1');
      const save = (await f.store.accounts.read(f.proof, f.device)).account!;
      const guest = await f.store.createDevice('imported-receipt-device');
      await f.store.accounts.select(f.proof, guest, { local: [...save.collection, { key: 'stats:p1', body: { firstWinGold: true }, updatedAt: 100 }], accountRevision: save.revision, deviceRevision: 0, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
      await f.store.matches.issue(f.proof, f.device, ticket('imported', 'bot', 'p1'), limits);
      await f.store.matches.commit(f.proof, f.device, 'imported', input(1, ok('imported')));
      expect((await f.store.ledger.entries(f.proof.accountId)).filter(e => e.source === 'first-win')).toEqual([expect.objectContaining({ gold: 0 })]);
    });

    for (const deletedSide of [0, 1] as const) for (const ranked of [false, true]) for (const submitBeforeDelete of [false, true]) {
      it(`1861 keeps status and pays the surviving seat after deleting seat ${deletedSide} (ranked=${ranked}, submitted=${submitBeforeDelete})`, async () => {
        const f = await make(), m = f.store.matches;
        await withProfile(f, f.proof, f.device, 'p1');
        const b = await opponent(f, 'delete-guest', 'p2');
        const seats = [{ proof: f.proof, device: f.device, profileId: 'p1' }, { ...b, profileId: 'p2' }] as const;
        const deleted = seats[deletedSide], survivorSide = deletedSide === 0 ? 1 : 0, survivor = seats[survivorSide];
        const id = 'delete-shared';
        await m.issue(f.proof, f.device, { ...ticket(id, 'online', 'p1'), ranked }, limits);
        await m.join(b.proof, b.device, id, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared, ranked });
        expect(await m.checkpoint(deleted.proof, deleted.device, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        const outcome = ok(id, 'online');
        if (!outcome.ok || !outcome.result) throw new Error('finished fixture required');
        outcome.result.winner = survivorSide;
        if (submitBeforeDelete) await m.commit(survivor.proof, survivor.device, id, input(1, outcome, { now: 300 }));
        expect(await m.read(survivor.proof, survivor.device, id)).toMatchObject({ status: 'open' });
        await f.auth.issueDeletion('delete-grant', deleted.proof, 1000000);
        const intents: DeletionIntent[] = [];
        const journal = { async read() { return [...intents]; }, async append(intent: DeletionIntent) { intents.push(intent); } };
        await f.store.deletions.delete(deleted.proof, 'delete-grant', journal);
        if (!submitBeforeDelete) expect(await m.commit(survivor.proof, survivor.device, id, input(1, outcome, { now: 300 }))).toMatchObject({ kind: 'verdict', verdict: { status: 'pending' } });
        const kept = await m.status(survivor.proof, survivor.device, id, 301, V, DEFAULT_ENDINGS);
        expect(kept).toMatchObject({ status: 'open', [deletedSide === 0 ? 'accountId' : 'opponentAccountId']: null, [deletedSide === 0 ? 'profileId' : 'opponentProfileId']: null });
        expect(JSON.stringify(kept)).not.toContain(deleted.proof.accountId);
        expect(JSON.stringify(kept)).not.toContain(deleted.profileId);
        expect(deletedSide === 0 ? kept?.declared : kept?.opponentDeclared).toEqual(deletedSide === 0 ? {
          loadout: { skin: 'plain', parts: [], color: '', ball: '' }, questPeriod: { daily: '', weekly: '' },
        } : null);
        await expect(m.read(deleted.proof, deleted.device, id)).rejects.toMatchObject({ code: 'unauthorized' });
        // A deleted seat remains occupied; another account cannot join it.
        await f.auth.issue({ hash: 'third-link', email: 'third@example.com', accountId: null, expiresAt: 1000000, requestHash: 'r' }, 100);
        const third = (await f.auth.redeem('third-link', { hash: 'third-session', csrfHash: 'c', now: 100, idleMs: 100000, absoluteMs: 200000, requestHash: 'r' }))!;
        const stranger = { accountId: third.accountId, sessionHash: 'third-session', now: () => 100 }, strangerDevice = await f.store.createDevice('third-device');
        expect(await m.join(stranger, strangerDevice, id, { now: 302, clock: () => 302, version: V, serverVersion: V, profileId: null, declared, ranked })).toMatchObject({ kind: 'taken' });
        expect(await m.read(stranger, strangerDevice, id)).toBeNull();
        expect(await m.checkpoint(survivor.proof, survivor.device, id, { tick: 90, digest: lk(1090), now: 302, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        if (ranked) expect(await m.settleDue(300 + DEFAULT_ENDINGS.objectionMs, 20, V)).toBe(1);
        expect(await m.status(survivor.proof, survivor.device, id, 300 + DEFAULT_ENDINGS.objectionMs, V, DEFAULT_ENDINGS)).toMatchObject({ status: 'settled', result: { winner: survivorSide, ending: 'one-receipt' } });
        const paid = ofTicket(await f.store.ledger.entries(survivor.proof.accountId), id);
        expect(sum(paid, 'gold')).toBeGreaterThan(0);
        expect(sum(paid, 'xp')).toBeGreaterThan(0);
        expect(await f.store.ledger.entries(deleted.proof.accountId)).toEqual([]);
        await f.store.deletions.reconcile(journal);
        await m.status(survivor.proof, survivor.device, id, 100000, V, DEFAULT_ENDINGS);
        expect(ofTicket(await f.store.ledger.entries(survivor.proof.accountId), id)).toEqual(paid);
      });
    }

    // Row locks only exist on PostgreSQL. Seat A's request holds A's account row (as every account write does) and waits;
    // seat B settles their shared ticket meanwhile. Its booking writes rows that reference A's account: it must not wait
    // for A's request, which on the way to the same ticket would close a deadlock (ticket -> account A -> ticket).
    // PostgreSQL only: memory has no row lock a second request could hold.
    it.runIf(!!holdDevice)('settles and books a shared ticket while the other seat\'s request holds its account row', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-h', 'p2');
      await m.issue(f.proof, f.device, ticket('h1', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'h1', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      expect(await m.checkpoint(b.proof, b.device, 'h1', { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(f.proof, f.device, 'h1', input(1, ok('h1', 'online'), { now: 300 }));
      const due = 300 + 90_000, release = await holdDevice!(f.device);
      const parked = m.status(f.proof, f.device, 'h1', due, V, DEFAULT_ENDINGS);
      try {
        await new Promise(r => setTimeout(r, 200));
        const settled = m.status(b.proof, b.device, 'h1', due, V, DEFAULT_ENDINGS);
        const first = await Promise.race([settled.then(() => 'settled'), new Promise(r => setTimeout(() => r('waited for the other seat'), 3000))]);
        expect(first).toBe('settled');
      } finally { await release(); }
      await parked;
      expect(await m.read(f.proof, f.device, 'h1')).toMatchObject({ status: 'settled', result: { ending: 'one-receipt' } });
      expect(ofTicket(await l.entries(me), 'h1').filter(e => e.source === 'match')).toHaveLength(1);
      expect(ofTicket(await l.entries(b.proof.accountId), 'h1').filter(e => e.source === 'match')).toHaveLength(1);
    });

    it('books a settled bot ticket once on its profile; a replay, a repeat and a concurrent commit book nothing more', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await m.issue(f.proof, f.device, ticket('b1', 'bot', 'p1'), limits);
      await Promise.all([m.commit(f.proof, f.device, 'b1', input(1, ok('b1'))), m.commit(f.proof, f.device, 'b1', input(1, ok('b1')))]);
      await m.commit(f.proof, f.device, 'b1', input(1, ok('b1')));
      await m.commit(f.proof, f.device, 'b1', input(1, null));
      const entries = ofTicket(await l.entries(me), 'b1');
      expect(entries.filter(e => e.source === 'match')).toHaveLength(1);
      expect(entries[0]).toMatchObject({ ticketId: 'b1', accountId: me, profileId: 'p1', economyVersion: ECONOMY_VERSION, bookedAt: 200 });
      const balance = await l.balance(me, 'p1');
      expect(balance).toMatchObject({ gold: sum(await l.entries(me), 'gold'), xp: sum(entries, 'xp'), rewardStreak: 1 });
      expect(balance!.gold).toBeGreaterThan(0);
    });

    it('books nothing for a rejected, a void or a profile-less ticket', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await m.issue(f.proof, f.device, ticket('r1', 'bot', 'p1'), limits);
      await m.commit(f.proof, f.device, 'r1', input(1, { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } }));
      await m.issue(f.proof, f.device, ticket('v1', 'bot', 'p1', 'sim-0.economy-0'), limits);
      expect(await m.commit(f.proof, f.device, 'v1', input(1, ok('v1')))).toEqual({ kind: 'void', reason: 'version' });
      await m.issue(f.proof, f.device, ticket('n1', 'bot', null), limits);
      expect(await m.commit(f.proof, f.device, 'n1', input(1, ok('n1')))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
    });

    it('books both seats of an online ticket, also when their profile ids are alike, once when both commit at the same time', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-o', 'p1');
      await m.issue(f.proof, f.device, ticket('o1', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'o1', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p1', declared });
      await Promise.all([m.commit(f.proof, f.device, 'o1', input(1, ok('o1', 'online'))), m.commit(b.proof, b.device, 'o1', input(1, ok('o1', 'online')))]);
      expect(await m.read(f.proof, f.device, 'o1')).toMatchObject({ status: 'settled' });
      const mine = ofTicket(await l.entries(me), 'o1'), theirs = ofTicket(await l.entries(b.proof.accountId), 'o1');
      expect(mine.filter(e => e.source === 'match')).toHaveLength(1);
      expect(theirs.filter(e => e.source === 'match')).toHaveLength(1);
      // Seat 0 won 15-3, seat 1 lost: the winner earns more, the loser's streak is reset.
      expect(sum(mine, 'gold')).toBeGreaterThan(sum(theirs, 'gold'));
      expect(await l.balance(b.proof.accountId, 'p1')).toMatchObject({ rewardStreak: 0, gold: sum(await l.entries(b.proof.accountId), 'gold'), xp: sum(theirs, 'xp') });
    });

    it('1330 books both seats of a ranked ticket that issueRanked stored, when both commit at the same time', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-r', 'p2');
      expect(await m.issueRanked({ proof: f.proof, device: f.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared },
        { ...ticket('rk1', 'online', 'p1'), ranked: true }, 200, limits)).toMatchObject({ kind: 'ok' });
      await Promise.all([m.commit(f.proof, f.device, 'rk1', input(1, ok('rk1', 'online'))), m.commit(b.proof, b.device, 'rk1', input(1, ok('rk1', 'online')))]);
      expect(await m.read(f.proof, f.device, 'rk1')).toMatchObject({ status: 'settled', ranked: true });
      const mine = ofTicket(await l.entries(me), 'rk1'), theirs = ofTicket(await l.entries(b.proof.accountId), 'rk1');
      expect(mine.filter(e => e.source === 'match')).toHaveLength(1);
      expect(theirs.filter(e => e.source === 'match')).toHaveLength(1);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: sum(await l.entries(me), 'gold'), xp: sum(mine, 'xp') });
      expect(await l.balance(b.proof.accountId, 'p2')).toMatchObject({ gold: sum(await l.entries(b.proof.accountId), 'gold'), xp: sum(theirs, 'xp') });
    });

    it('books a ticket the sweep and two status reads decide at the same time once per profile (one-receipt)', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-x', 'p2');
      await m.issue(f.proof, f.device, ticket('cc1', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'cc1', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      expect(await m.checkpoint(b.proof, b.device, 'cc1', { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(f.proof, f.device, 'cc1', input(1, ok('cc1', 'online'), { now: 300 }));
      const due = 300 + 90_000;
      await Promise.all([m.status(f.proof, f.device, 'cc1', due, V, DEFAULT_ENDINGS), m.settleDue(due, 10, V), m.status(b.proof, b.device, 'cc1', due, V, DEFAULT_ENDINGS)]);
      expect(await m.read(f.proof, f.device, 'cc1')).toMatchObject({ status: 'settled', result: { ending: 'one-receipt' } });
      expect(ofTicket(await l.entries(me), 'cc1').filter(e => e.source === 'match')).toHaveLength(1);
      expect(ofTicket(await l.entries(b.proof.accountId), 'cc1').filter(e => e.source === 'match')).toHaveLength(1);
      expect(await m.settleDue(due + 1, 10, V)).toBe(0);
      expect(ofTicket(await l.entries(me), 'cc1').filter(e => e.source === 'match')).toHaveLength(1);
    });

    it('books an agreed AFK end as `afk` and a departure as `departure`, the leaver with the points it played (#2411)', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-a', 'p2');
      await m.issue(f.proof, f.device, ticket('af1', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'af1', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      const idle = seatEnd(3000, { at: 60_000, end: { ...facts(3000), lastActive: [2990, 100] } });
      await m.commit(f.proof, f.device, 'af1', input(3, { ok: true, result: null, end: idle }, { now: 60_000 }));
      expect(await m.commit(b.proof, b.device, 'af1', input(3, null, { now: 61_000 }))).toMatchObject({ verdict: { status: 'accepted', result: { ending: 'afk' } } });
      expect(ofTicket(await l.entries(me), 'af1').map(e => e.source)).toContain('afk');
      expect(ofTicket(await l.entries(b.proof.accountId), 'af1').map(e => e.source)).toContain('afk');
      // The log ends in the set break after 15:3: the finished set is paid once (#2869).
      expect(ofTicket(await l.entries(me), 'af1')).toContainEqual(expect.objectContaining({ source: 'afk', gold: 30, xp: 112 }));
      expect(ofTicket(await l.entries(b.proof.accountId), 'af1')).toContainEqual(expect.objectContaining({ source: 'afk', gold: 3, xp: 50 }));

      await m.issue(f.proof, f.device, ticket('dp1', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'dp1', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      expect(await m.checkpoint(b.proof, b.device, 'dp1', { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      const left = seatEnd(120, { end: { ...facts(120, [4, 2], [0, 0], 1120), evidence: { sets: [0, 0], score: [4, 2], setScores: [] } } });
      await m.commit(f.proof, f.device, 'dp1', input(1, { ok: true, result: null, end: left }, { now: 300 }));
      expect(await m.status(f.proof, f.device, 'dp1', 250 + 90_000, V, DEFAULT_ENDINGS)).toMatchObject({ status: 'settled', result: { ending: 'departure', winner: 0 } });
      const stayed = ofTicket(await l.entries(me), 'dp1'), leaver = ofTicket(await l.entries(b.proof.accountId), 'dp1');
      // Seat 0 stayed at 4:2: four points and its smash as a won game.
      expect(stayed).toContainEqual(expect.objectContaining({ source: 'departure', gold: 14, xp: 90 }));
      // Seat 1 left at 4:2: two points and its smashes, no game amount and no win extras.
      expect(leaver).toEqual([expect.objectContaining({ source: 'departure', gold: 2, xp: 8 })]);
      expect(leaver[0]!.xp).toBeLessThan(stayed.find(e => e.source === 'departure')!.xp);
    });

    // Maintainer decision on #2672: before the first point the staying seat gets 10 gold and 80 XP, the leaving seat nothing. Only a
    // ranked ticket counts a 0:0 departure (#1332). The client's half: match-settlement.test.ts "a departure before the first point".
    it.each([true, false])('2672 a departure at 0:0 books the staying seat 10 gold and 80 XP when ranked, else nothing (ranked=%s)', async ranked => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId, id = 'dp0';
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-z', 'p2'), t = { ...ticket(id, 'online', 'p1'), ranked };
      if (ranked) {
        expect(await m.issueRanked({ proof: f.proof, device: f.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared }, t, 200, limits)).toMatchObject({ kind: 'ok' });
      } else {
        await m.issue(f.proof, f.device, t, limits);
        await m.join(b.proof, b.device, id, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      }
      expect(await m.checkpoint(b.proof, b.device, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      const left = seatEnd(120, { events: [], end: { ...facts(120, [0, 0], [0, 0], 1120), evidence: { sets: [0, 0], score: [0, 0], setScores: [] }, smashes: [0, 0] } });
      await m.commit(f.proof, f.device, id, input(1, { ok: true, result: null, end: left }, { now: 300, length: 120 }));
      expect(await m.status(f.proof, f.device, id, 250 + 90_000, V, DEFAULT_ENDINGS)).toMatchObject(ranked
        ? { status: 'settled', result: { ending: 'departure', winner: 0, score: [0, 0] } } : { status: 'void', reason: 'untouched' });
      const stayed = ofTicket(await l.entries(me), id), leaver = ofTicket(await l.entries(b.proof.accountId), id);
      expect(stayed.filter(e => e.source === 'departure').map(e => [e.gold, e.xp])).toEqual(ranked ? [[10, 80]] : []);
      if (!ranked) expect(stayed).toEqual([]);
      expect([sum(leaver, 'gold'), sum(leaver, 'xp')]).toEqual([0, 0]);
    });

    it('deletes an account\'s entries and balances; the other seat of a shared ticket keeps its own', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-d', 'p2');
      await m.issue(f.proof, f.device, ticket('d1', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'd1', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      await m.commit(f.proof, f.device, 'd1', input(1, ok('d1', 'online')));
      await m.commit(b.proof, b.device, 'd1', input(1, ok('d1', 'online')));
      expect((await l.entries(me)).length).toBeGreaterThan(0);
      await l.deleteAllForAccount(me);
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
      expect(ofTicket(await l.entries(b.proof.accountId), 'd1').length).toBeGreaterThan(0);
      expect(await l.balance(b.proof.accountId, 'p2')).not.toBeNull();
    });

    // A statement timeout (57014) while the booking waits for a balance row cancels the booking; like the other lock errors it
    // must fail the settlement, so the ticket never settles without its ledger rows (#1364).
    // PostgreSQL only: memory has no statement timeout and no rollback.
    it.runIf(!!timeout)('does not settle a ticket whose booking a statement timeout cancelled; the next read settles and books it', async () => {
      const f = await timeout!.make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await m.issue(f.proof, f.device, ticket('s1', 'bot', 'p1'), limits);
      const release = await timeout!.holdBalance(me, 'p1');
      let failure: unknown = null;
      try { await m.commit(f.proof, f.device, 's1', input(1, ok('s1'))); } catch (e) { failure = e; } finally { await release(); }
      // Any other commit error would also leave the ticket open: only the statement timeout proves the wait was cut off.
      expect(failure).toMatchObject({ code: '57014' });
      expect(await m.read(f.proof, f.device, 's1')).not.toMatchObject({ status: 'settled' });
      expect(ofTicket(await l.entries(me), 's1')).toEqual([]);
      expect(await m.commit(f.proof, f.device, 's1', input(1, ok('s1')))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await m.read(f.proof, f.device, 's1')).toMatchObject({ status: 'settled' });
      expect(ofTicket(await l.entries(me), 's1').length).toBeGreaterThan(0);
    });

    it('settles the ticket even when its booking fails: the shadow ledger never blocks a verified result', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await m.issue(f.proof, f.device, ticket('x1', 'bot', 'p1'), limits);
      // A result the settlement cannot read: the booking throws inside the ticket's write.
      const broken = { ...verified('x1'), setScores: null } as unknown as VerifiedResult;
      expect(await m.commit(f.proof, f.device, 'x1', input(1, { ok: true, result: broken, end: null }))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await m.read(f.proof, f.device, 'x1')).toMatchObject({ status: 'settled' });
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
    });
  });
}
