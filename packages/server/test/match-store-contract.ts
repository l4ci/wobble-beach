import { expect, it, vi } from 'vitest';
import type { MatchTicketMode, VerifiedResult } from '@wobble/shared';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { CommitInput, NewTicket, Outcome } from '../src/match-store';
import { DEFAULT_ENDINGS, encodeTrail, tickHz, type SeatEnd } from '../src/match-endings';
import type { MatchDeclared } from '@wobble/shared';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import type { AccountProof } from '../src/account-save-store';
import { DeletionPendingError, type DeletionJournal } from '../src/deletion-store';

export const declared = (skin = 'plain', daily = '2026-11-19'): MatchDeclared =>
  ({ loadout: { skin, parts: ['headband:gold'], color: 'Grün', ball: 'ball:white' }, questPeriod: { daily, weekly: '2026-11-16' } });
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
export const ticket = (id: string, mode: MatchTicketMode = 'bot', issuedAt = 100): NewTicket =>
  ({ id, profileId: null, declared: declared(), mode, rules: { mode, custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: 'v1', issuedAt, expiresAt: issuedAt + 1000, ranked: false });
const verified = (id: string, mode: MatchTicketMode = 'bot'): VerifiedResult =>
  ({ ticketId: id, mode, version: 'v1', winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], ticks: 100, playSeconds: 2, checksum: 123 });
/** The state facts of a verified log at `tick` (slice 3's ends). */
const facts = (tick = 100, score: [number, number] = [15, 3], sets: [number, number] = [1, 0], checksum = 123) =>
  ({ tick, checksum, evidence: { sets, score, setScores: [[15, 3]] as [number, number][] }, smashes: [1, 2] as [number, number], playSeconds: 2, lastActive: [90, 95] as [number | null, number | null] });
/** A chain link standing for the number `n` (hand-made facts: the link after tick 30·k of a log is `lk(base + 30·k)`). */
const lk = (n: number): string => { const b = Buffer.alloc(16); b.writeUInt32LE(n >>> 0); return b.toString('hex'); };
/** The chain of a log of `links` links that follows `base` before tick `diverge` and another one from there. */
const chainOf = (links: number, base = 1000, diverge = Infinity): string =>
  Buffer.concat(Array.from({ length: links }, (_, k) => Buffer.from(lk((k + 1) * 30 < diverge ? base + (k + 1) * 30 : 7 + k), 'hex'))).toString('base64');
/** A verified online log of `length` ticks: checksum and link `base + 30·k` after tick 30·k, the score of `events` from their ticks on. */
const seatEnd = (length: number, over: Partial<SeatEnd> = {}, base = 1000): SeatEnd => ({
  at: 200, length, checksum: base + length, finished: false, end: facts(length, [15, 3], [1, 0], base + length),
  trail: encodeTrail(Array.from({ length: Math.floor(length / 30) }, (_, k) => base + (k + 1) * 30)), chain: chainOf(Math.floor(length / 30), base), events: [facts(45, [1, 0], [0, 0], 0)], ...over,
});
const ok = (id: string, mode: MatchTicketMode = 'bot'): Outcome =>
  ({ ok: true, result: verified(id, mode), end: mode === 'online' ? seatEnd(100, { finished: true, checksum: 123, end: facts() }) : null });
const digest = (n: number) => Buffer.alloc(32, n);
const input = (n: number, outcome: Outcome | null, over: Partial<CommitInput> = {}): CommitInput => ({ digest: digest(n), now: 200, serverVersion: 'v1', outcome, length: 100, endings: DEFAULT_ENDINGS, ...over });
export const limits = 20;
type Harness = Awaited<ReturnType<typeof accountHarness>>;
/** Stores profile `id` in the account's synced collection (the client's first account save). */
async function withProfile(f: Harness, proof: Harness['proof'], device: string, id: string): Promise<void> {
  const deviceRevision = (await f.store.accounts.read(proof, device)).device.revision;
  const doc = { key: `profile:${id}` as const, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: 100 };
  await f.store.accounts.select(proof, device, { local: [doc], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
}

const noJournal = (): DeletionJournal => ({ read: async () => [], append: async () => {} });
/** A third account beside the harness's two, signed in at the harness clock. */
async function secondOther(f: Harness): Promise<AccountProof> {
  const now = f.proof.now();
  await f.auth.issue({ hash: 'grant-third', email: 'third@example.com', accountId: null, expiresAt: 1_000_000, requestHash: 'r' }, now);
  const a = (await f.auth.redeem('grant-third', { hash: 'session-third', csrfHash: 'csrf', now, idleMs: 100_000, absoluteMs: 200_000, requestHash: 'r' }))!;
  return { accountId: a.accountId, sessionHash: 'session-third', now: f.proof.now };
}

/** Stored evidence no rule can read: a receipt marker of seat 1 that is null, so the sweep's own step throws before any write. */
export const UNREADABLE_MARKERS = [[], [null]];
/**
 * `corrupt` gives the stored ticket `id` of the harness account `UNREADABLE_MARKERS`, past every rule. `rowLocks`: the store holds a request on the ticket until it ends (PostgreSQL). The memory store never makes a request wait, so there the late clock cannot follow the holder. */
export function matchStoreContract(name: string, make: () => Promise<Harness>, { corrupt, rowLocks = true }: { corrupt: (f: Harness, id: string) => Promise<void>; rowLocks?: boolean }): void {
  contractSuite(`1078 ${name} match store contract`, () => {
    it.each([
      { label: 'host profile before bracket, career and cap', over: { profileId: 'foreign', bracketId: 'missing', career: CAREER_OPPONENTS[1]!.id }, kind: 'unknown-profile' },
      { label: 'local profile before career and cap', over: { localSeat: { profileId: 'foreign', declared: declared() }, career: CAREER_OPPONENTS[1]!.id }, kind: 'unknown-profile' },
      { label: 'bracket before career and cap', over: { bracketId: 'missing', career: CAREER_OPPONENTS[1]!.id }, kind: 'unknown-bracket' },
      { label: 'career before cap', over: { career: CAREER_OPPONENTS[1]!.id }, kind: 'career-locked' },
      { label: 'cap after admission', over: {}, kind: 'too-many' },
    ])('1999 uses production issue refusal order: $label', async ({ over, kind }) => {
      const f = await make(), m = f.store.matches;
      await withProfile(f, f.proof, f.device, 'p1');
      expect(await m.issue(f.proof, f.device, { ...ticket('admission'), profileId: 'p1', ...over }, 0)).toEqual({ kind });
      expect(await m.read(f.proof, f.device, 'admission')).toBeNull();
    });

    it('1999 refuses ranked same-account before authenticating either seat', async () => {
      const f = await make(), m = f.store.matches;
      const host = { proof: { ...f.proof, sessionHash: 'invalid' }, device: f.device, profileId: 'foreign', declared: declared() };
      const guest = { ...host, proof: f.proof };
      await expect(m.issueRanked(host, guest, ticket('same', 'online'), 150, 0)).resolves.toEqual({ kind: 'same-account' });
      expect(await m.read(f.proof, f.device, 'same')).toBeNull();
    });

    it('1999 checks both ranked profiles before the host cap and stores no refused pairing', async () => {
      const f = await make(), m = f.store.matches, proof = await f.other(), device = await f.store.createDevice('admission-guest');
      const host = { proof: f.proof, device: f.device, profileId: null, declared: declared() };
      const guest = { proof, device, profileId: 'foreign', declared: declared() };
      expect(await m.issueRanked(host, guest, ticket('ranked-admission', 'online'), 150, 0)).toEqual({ kind: 'unknown-profile' });
      expect(await m.issueRanked(host, { ...guest, profileId: null }, ticket('ranked-admission', 'online'), 150, 0)).toEqual({ kind: 'too-many' });
      await expect(m.issueRanked(host, { ...guest, proof: { ...proof, sessionHash: 'invalid' } }, ticket('ranked-admission', 'online'), 150, 0)).rejects.toMatchObject({ code: 'unauthorized' });
      expect(await m.read(f.proof, f.device, 'ranked-admission')).toBeNull();
    });

    it('issues tickets, caps the open ones per issuer, frees the slot at expiry and hides tickets from strangers', async () => {
      const f = await make(), m = f.store.matches;
      const a = await m.issue(f.proof, f.device, ticket('a1'), 2);
      expect(a).toMatchObject({ kind: 'ok', ticket: { id: 'a1', accountId: f.proof.accountId, status: 'open', opponentAccountId: null, digest0: null, result: null, rules: { level: 1 } } });
      expect(await m.issue(f.proof, f.device, ticket('a2'), 2)).toMatchObject({ kind: 'ok' });
      expect(await m.issue(f.proof, f.device, ticket('a3'), 2)).toEqual({ kind: 'too-many' });
      expect(await m.issue(f.proof, f.device, ticket('a4', 'bot', 1200), 2)).toMatchObject({ kind: 'ok' }); // the first two expired by then
      const foreign = await f.other(), second = await f.store.createDevice('second');
      expect(await m.issue(foreign, second, ticket('b1'), 2)).toMatchObject({ kind: 'ok' });
      expect(await m.read(f.proof, f.device, 'a1')).toMatchObject({ id: 'a1' });
      expect(await m.read(foreign, second, 'a1')).toBeNull();
      expect(await m.read(f.proof, f.device, 'missing')).toBeNull();
    });

    it('1586 keeps the admitted event from issue to read and stores null for a ticket without one', async () => {
      const f = await make(), m = f.store.matches;
      const event = { kind: 'event' as const, catalogVersion: 2 as const, weekId: '2026-01-05', eventId: 'jupiter' as const };
      await m.issue(f.proof, f.device, { ...ticket('ev1'), event }, 5);
      await m.issue(f.proof, f.device, ticket('ev2'), 5);
      expect((await m.read(f.proof, f.device, 'ev1'))?.event).toEqual(event);
      expect((await m.read(f.proof, f.device, 'ev2'))?.event).toBeNull();
    });

    it('1346 counts open local and open online tickets against separate caps: abandoned bot tickets never block an online or ranked ticket', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('cap-guest');
      expect(await m.issue(f.proof, f.device, ticket('lc1', 'bot'), 2)).toMatchObject({ kind: 'ok' });
      expect(await m.issue(f.proof, f.device, ticket('lc2', '2p'), 2)).toMatchObject({ kind: 'ok' });
      expect(await m.issue(f.proof, f.device, ticket('lc3', 'tournament'), 2)).toEqual({ kind: 'too-many' });
      expect(await m.issue(f.proof, f.device, ticket('oc1', 'online'), 2)).toMatchObject({ kind: 'ok' });
      const host = { proof: f.proof, device: f.device, profileId: null, declared: declared() };
      const guest = { proof: b, device: bd, profileId: null, declared: declared('spiky') };
      expect(await m.issueRanked(host, guest, { ...ticket('rc1', 'online'), ranked: true }, 150, 2)).toMatchObject({ kind: 'ok' });
      expect(await m.issue(f.proof, f.device, ticket('oc2', 'online'), 2)).toEqual({ kind: 'too-many' });
      expect(await m.issue(f.proof, f.device, ticket('lc4', 'bot'), 2)).toEqual({ kind: 'too-many' });
    });

    it('1330 stores the ranked flag at issue and lets only a ranked join bind a ranked ticket (and only an ordinary join an unranked one)', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('ranked-guest');
      expect(await m.issue(f.proof, f.device, { ...ticket('r1', 'online'), ranked: true }, limits)).toMatchObject({ kind: 'ok', ticket: { id: 'r1', ranked: true } });
      expect(await m.issue(f.proof, f.device, ticket('r2', 'online'), limits)).toMatchObject({ kind: 'ok', ticket: { id: 'r2', ranked: false } });
      expect(await m.read(f.proof, f.device, 'r1')).toMatchObject({ ranked: true });
      expect(await m.read(f.proof, f.device, 'r2')).toMatchObject({ ranked: false });
      const join = { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') };
      expect(await m.join(b, bd, 'r1', join)).toEqual({ kind: 'not-found' });
      expect(await m.join(b, bd, 'r2', { ...join, ranked: true })).toEqual({ kind: 'not-found' });
      expect(await m.join(b, bd, 'r1', { ...join, ranked: true })).toMatchObject({ kind: 'ok', ticket: { id: 'r1', ranked: true, opponentAccountId: b.accountId } });
      expect(await m.join(b, bd, 'r2', join)).toMatchObject({ kind: 'ok', ticket: { id: 'r2', ranked: false } });
      expect(await m.read(b, bd, 'r1')).toMatchObject({ ranked: true });
    });

    it('checks the session and the device like the other account stores', async () => {
      const f = await make(), m = f.store.matches;
      await expect(m.issue({ ...f.proof, sessionHash: 'invalid' }, f.device, ticket('x'), limits)).rejects.toMatchObject({ code: 'unauthorized' });
      await m.issue(f.proof, f.device, ticket('x'), limits);
      await f.auth.revoke(f.proof.sessionHash);
      await expect(m.read(f.proof, f.device, 'x')).rejects.toMatchObject({ code: 'unauthorized' });
    });

    it('binds seat 1 once: idempotent for the joiner, refusals for the issuer, a third account, other modes, expiry and versions', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest');
      await m.issue(f.proof, f.device, ticket('o1', 'online'), limits);
      await m.issue(f.proof, f.device, ticket('bot1'), limits);
      await withProfile(f, b, bd, 'p-guest');
      const join = { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: 'p-guest', declared: declared('spiky') };
      expect(await m.join(b, bd, 'bot1', join)).toEqual({ kind: 'not-found' });
      expect(await m.join(b, bd, 'missing', join)).toEqual({ kind: 'not-found' });
      expect(await m.join(f.proof, f.device, 'o1', join)).toEqual({ kind: 'same-account' });
      expect(await m.join(b, bd, 'o1', { ...join, version: 'v0' })).toEqual({ kind: 'version' });
      // the joiner's own version differs from a current ticket: refused, the ticket stays open (a stale ticket voids: see below)
      expect(await m.join(b, bd, 'o1', { ...join, now: 5000, clock: () => 5000 })).toEqual({ kind: 'expired' });
      const first = await m.join(b, bd, 'o1', join);
      expect(first).toMatchObject({ kind: 'ok', ticket: { id: 'o1', opponentAccountId: b.accountId, opponentProfileId: 'p-guest' } });
      expect(await m.join(b, bd, 'o1', join)).toEqual(first);
    });

    it('stores each seat\'s declared loadout and quest period as given, unverified, and never changes them on a repeat', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-decl');
      const issued = await m.issue(f.proof, f.device, ticket('dc1', 'online'), limits);
      expect(issued).toMatchObject({ kind: 'ok', ticket: { declared: declared(), opponentDeclared: null } });
      const join = { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') };
      expect(await m.join(b, bd, 'dc1', join)).toMatchObject({ kind: 'ok', ticket: { declared: declared(), opponentDeclared: declared('spiky') } });
      // a repeat with another claim returns the stored one: the claim was fixed before the match
      expect(await m.join(b, bd, 'dc1', { ...join, declared: declared('bumps', '2026-11-20') })).toMatchObject({ kind: 'ok', ticket: { opponentDeclared: declared('spiky') } });
      await m.commit(f.proof, f.device, 'dc1', input(1, ok('dc1', 'online')));
      expect(await m.read(b, bd, 'dc1')).toMatchObject({ declared: declared(), opponentDeclared: declared('spiky') });
    });

    it('voids an open ticket of another version on submit and on join, also an unjoined online one, and frees the issuer\'s slot', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-void');
      await m.issue(f.proof, f.device, ticket('vo1', 'online'), 2);
      await m.issue(f.proof, f.device, ticket('vo2', 'online'), 2);
      expect(await m.commit(f.proof, f.device, 'vo1', input(1, null, { serverVersion: 'v2', digest: null }))).toEqual({ kind: 'void', reason: 'version' });
      const join = { now: 200, clock: () => 200, version: 'v2', serverVersion: 'v2', profileId: null, declared: declared() };
      expect(await m.join(b, bd, 'vo2', join)).toEqual({ kind: 'void' });
      expect(await m.join(b, bd, 'vo2', join)).toEqual({ kind: 'void' });
      expect(await m.read(f.proof, f.device, 'vo2')).toMatchObject({ status: 'void', opponentAccountId: null, dueAt: null, closing: { rule: 0 } });
      expect(await m.issue(f.proof, f.device, ticket('vo3'), 2)).toMatchObject({ kind: 'ok' });
      expect(await m.issue(f.proof, f.device, ticket('vo4'), 2)).toMatchObject({ kind: 'ok' });
    });

    it('lets two accounts join at the same time and seats exactly one of them', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-b');
      await f.auth.issue({ hash: 'grant-third', email: 'third@example.com', accountId: null, expiresAt: 1000000, requestHash: 'r' }, 100);
      const t = (await f.auth.redeem('grant-third', { hash: 'session-third', csrfHash: 'csrf', now: 100, idleMs: 100000, absoluteMs: 200000, requestHash: 'r' }))!;
      const third = { accountId: t.accountId, sessionHash: 'session-third', now: () => 100 }, td = await f.store.createDevice('guest-c');
      await m.issue(f.proof, f.device, ticket('race', 'online'), limits);
      const join = { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') };
      const kinds = (await Promise.all([m.join(b, bd, 'race', join), m.join(third, td, 'race', join)])).map(r => r.kind).sort();
      expect(kinds).toEqual(['ok', 'taken']);
      const seated = (await m.read(f.proof, f.device, 'race'))!.opponentAccountId;
      expect([b.accountId, third.accountId]).toContain(seated);
    });

    it('settles a bot ticket once: verdict, replay of the same log, ticket-used for another', async () => {
      const f = await make(), m = f.store.matches;
      await m.issue(f.proof, f.device, ticket('s1'), limits);
      expect(await m.commit(f.proof, f.device, 's1', input(1, null))).toMatchObject({ kind: 'verify', ticket: { id: 's1', seed: 5, rules: { level: 1 } } });
      const done = await m.commit(f.proof, f.device, 's1', input(1, ok('s1')));
      expect(done).toEqual({ kind: 'verdict', verdict: { status: 'accepted', result: verified('s1') } });
      expect(await m.commit(f.proof, f.device, 's1', input(1, null))).toEqual(done);
      expect(await m.commit(f.proof, f.device, 's1', input(2, null))).toEqual({ kind: 'used' });
      const stored = await m.read(f.proof, f.device, 's1');
      expect(stored).toMatchObject({ status: 'settled', closedAt: 200, result: verified('s1') });
      expect(stored!.digest0).toEqual(digest(1));
      expect(await m.commit(await f.other(), await f.store.createDevice('stranger'), 's1', input(1, null))).toEqual({ kind: 'not-found' });
    });

    it('closes a rejected verification with its reason and detail, and never retries it', async () => {
      const f = await make(), m = f.store.matches;
      await m.issue(f.proof, f.device, ticket('r1'), limits);
      const bad: Outcome = { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } };
      expect(await m.commit(f.proof, f.device, 'r1', input(1, bad))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'checksum' } });
      expect(await m.read(f.proof, f.device, 'r1')).toMatchObject({ status: 'rejected', reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } });
      expect(await m.commit(f.proof, f.device, 'r1', input(2, ok('r1')))).toEqual({ kind: 'used' });
      expect(await m.commit(f.proof, f.device, 'r1', input(1, null))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'checksum' } });
    });

    it('answers expiry and a version change without a verification', async () => {
      const f = await make(), m = f.store.matches;
      await m.issue(f.proof, f.device, ticket('e1'), limits);
      await m.issue(f.proof, f.device, ticket('v1'), limits);
      expect(await m.commit(f.proof, f.device, 'e1', input(1, null, { now: 5000 }))).toEqual({ kind: 'expired' });
      expect(await m.commit(f.proof, f.device, 'v1', input(1, null, { serverVersion: 'v2' }))).toEqual({ kind: 'void', reason: 'version' });
      expect(await m.commit(f.proof, f.device, 'v1', input(1, ok('v1'), { serverVersion: 'v2' }))).toEqual({ kind: 'void', reason: 'version' });
      // void carries no penalty: no digest, no reject status or detail (the reason names the void cause), no result, and the slot is free again
      expect(await m.read(f.proof, f.device, 'v1')).toMatchObject({ status: 'void', reason: 'version', detail: null, digest0: null, digest1: null, result: null, closedAt: 200 });
      expect(await m.issue(f.proof, f.device, ticket('v2'), 2)).toMatchObject({ kind: 'ok' });
    });

    it('takes a give-up of a bot ticket after its expiry and closes the ticket once (#2683)', async () => {
      const f = await make(), m = f.store.matches;
      for (const id of ['lg1', 'lg2']) await m.issue(f.proof, f.device, ticket(id), limits);
      await m.issue(f.proof, f.device, ticket('lg3', '2p'), limits);
      for (const id of ['lg1', 'lg2', 'lg3']) await m.markStarted(f.proof, f.device, id, 100, 'v1');
      const late = { now: 5000, giveUp: true };
      const given: Outcome = { ok: true, end: null, result: { ...verified('lg1'), winner: 1, ending: 'giveup', giver: 0 } };
      expect(await m.commit(f.proof, f.device, 'lg1', input(1, null, { ...late, digest: null }))).toEqual({ kind: 'digest' });
      expect(await m.commit(f.proof, f.device, 'lg1', input(1, null, late))).toMatchObject({ kind: 'verify' });
      const accepted = { kind: 'verdict', verdict: { status: 'accepted', result: { ending: 'giveup', giver: 0 } } };
      expect(await m.commit(f.proof, f.device, 'lg1', input(1, given, late))).toMatchObject(accepted);
      expect(await m.read(f.proof, f.device, 'lg1')).toMatchObject({ status: 'settled', closedAt: 5000 });
      // the same log again reads the stored verdict; another log (a late report, a copied storage) is refused
      expect(await m.commit(f.proof, f.device, 'lg1', input(1, null, late))).toMatchObject(accepted);
      expect(await m.commit(f.proof, f.device, 'lg1', input(2, given, late))).toEqual({ kind: 'used' });
      // the flag on a log that turns out finished does not carry a win past the expiry, and other modes keep it
      expect(await m.commit(f.proof, f.device, 'lg2', input(1, ok('lg2'), late))).toEqual({ kind: 'expired' });
      expect(await m.read(f.proof, f.device, 'lg2')).toMatchObject({ status: 'open', result: null });
      expect(await m.commit(f.proof, f.device, 'lg3', input(1, null, { ...late, digest: null }))).toEqual({ kind: 'expired' });
    });

    it('keeps a tournament and an online ticket expired for a late give-up: the ticket stays open (#2683)', async () => {
      const f = await make(), m = f.store.matches, b = await f.other(), bd = await f.store.createDevice('guest-late');
      await m.issue(f.proof, f.device, ticket('lt1', 'tournament'), limits);
      await m.issue(f.proof, f.device, ticket('lo1', 'online'), limits);
      expect(await m.join(b, bd, 'lo1', { now: 150, clock: () => 150, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() })).toMatchObject({ kind: 'ok' });
      for (const [id, mode] of [['lt1', 'tournament'], ['lo1', 'online']] as const) {
        const given: Outcome = { ok: true, end: null, result: { ...verified(id, mode), winner: 1, ending: 'giveup', giver: 0 } };
        for (const over of [{ digest: null }, {}]) expect(await m.commit(f.proof, f.device, id, input(1, given, { now: 5000, giveUp: true, ...over })), id).toEqual({ kind: 'expired' });
        expect(await m.read(f.proof, f.device, id), id).toMatchObject({ status: 'open', result: null, closedAt: null });
      }
    });

    it('takes a late give-up of a career ticket: booked, no career win (#2683)', async () => {
      const f = await make(), m = f.store.matches;
      await withProfile(f, f.proof, f.device, 'p1');
      expect(await m.issue(f.proof, f.device, { ...ticket('lk1'), profileId: 'p1', career: CAREER_OPPONENTS[0]!.id }, limits)).toMatchObject({ kind: 'ok' });
      const given: Outcome = { ok: true, end: null, result: { ...verified('lk1'), winner: 1, ending: 'giveup', giver: 0 } };
      expect(await m.commit(f.proof, f.device, 'lk1', input(1, given, { now: 5000, giveUp: true }))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await m.read(f.proof, f.device, 'lk1')).toMatchObject({ status: 'settled', closedAt: 5000, result: { ending: 'giveup' } });
      expect(await m.careerStep(f.proof.accountId, 'p1')).toBe(0);
    });

    it('closes the ticket as rejected for a late flagged log that fails verification (#2683)', async () => {
      const f = await make(), m = f.store.matches;
      await m.issue(f.proof, f.device, ticket('lz1'), limits);
      const refused: Outcome = { ok: false, reason: 'no-finish', detail: {} };
      const late = { now: 5000, giveUp: true };
      expect(await m.commit(f.proof, f.device, 'lz1', input(1, refused, late))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'no-finish' } });
      expect(await m.read(f.proof, f.device, 'lz1')).toMatchObject({ status: 'rejected', reason: 'no-finish', closedAt: 5000, result: null });
      expect(await m.commit(f.proof, f.device, 'lz1', input(2, null, late))).toEqual({ kind: 'used' });
    });

    it('answers every state that needs no log before asking for its digest', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-p');
      await m.issue(f.proof, f.device, ticket('d1'), limits);
      await m.markStarted(f.proof, f.device, 'd1', 100, 'v1');
      await m.issue(f.proof, f.device, ticket('d2', 'online'), limits);
      const pre = (over: Partial<CommitInput> = {}): CommitInput => ({ ...input(0, null), digest: null, ...over });
      expect(await m.commit(f.proof, f.device, 'missing', pre())).toEqual({ kind: 'not-found' });
      expect(await m.commit(b, bd, 'd1', pre())).toEqual({ kind: 'not-found' });
      expect(await m.commit(f.proof, f.device, 'd2', pre())).toEqual({ kind: 'unjoined' });
      expect(await m.commit(f.proof, f.device, 'd1', pre({ now: 5000 }))).toEqual({ kind: 'expired' });
      expect(await m.commit(f.proof, f.device, 'd1', pre())).toEqual({ kind: 'digest' });
      // a closed ticket needs the digest to tell a replay of the seat's own log from another log
      await m.commit(f.proof, f.device, 'd1', input(1, ok('d1')));
      expect(await m.commit(f.proof, f.device, 'd1', pre())).toEqual({ kind: 'digest' });
      expect(await m.read(f.proof, f.device, 'd1')).toMatchObject({ status: 'settled' });
    });

    it('2706 counts a local log only from its start mark: none or one too close refuses it as too fast, one a match time before takes it', async () => {
      const f = await make(), m = f.store.matches;
      const long = (id: string): NewTicket => ({ ...ticket(id), expiresAt: 10_000_000 });
      for (const id of ['sm1', 'sm2', 'sm3']) await m.issue(f.proof, f.device, long(id), limits);
      for (const id of ['sm2', 'sm3']) expect(await m.markStarted(f.proof, f.device, id, 1_000, 'v1')).toEqual({ kind: 'ok', seed: 5 });
      // a log of one minute of ticks at the ticket's rate; the tolerance is 5 % and 300 ticks
      const length = 60 * tickHz(ticket('x').rules);
      const at = (ms: number): CommitInput => ({ ...input(0, null), digest: null, length, now: ms, arrivedAt: ms });
      const tooFast = { kind: 'verdict', verdict: { status: 'rejected', reason: 'too-fast' } };
      // no mark: never counted, however long the ticket was open
      expect(await m.commit(f.proof, f.device, 'sm1', at(1_000_000))).toEqual(tooFast);
      expect(await m.read(f.proof, f.device, 'sm1')).toMatchObject({ status: 'rejected', reason: 'too-fast', detail: { length, allowed: 0 } });
      // marked half a match before the log: too close
      expect(await m.commit(f.proof, f.device, 'sm2', at(1_000 + 30_000))).toEqual(tooFast);
      // marked a full match before the log: the log goes on to its digest and verification
      expect(await m.commit(f.proof, f.device, 'sm3', at(1_000 + 60_000))).toEqual({ kind: 'digest' });
      // a late mark changes nothing on a closed ticket, and a marked one cannot be released
      expect(await m.markStarted(f.proof, f.device, 'sm1', 2_000_000, 'v1')).toEqual({ kind: 'closed' });
      expect(await m.release(f.proof, f.device, 'sm3', 70_000)).toEqual({ kind: 'started' });
    });

    it('2787 a start mark on a ticket of another version closes it void and gives no seed; one on the same version keeps its answer', async () => {
      const f = await make(), m = f.store.matches, b = await f.other(), bd = await f.store.createDevice('guest-start-version');
      const mark = (id: string, now: number, serverVersion: string) => m.markStarted(f.proof, f.device, id, now, serverVersion);
      for (const id of ['mv1', 'mv2']) await m.issue(f.proof, f.device, ticket(id), 2);
      for (const now of [150, 160]) expect(await mark('mv2', now, 'v1')).toEqual({ kind: 'ok', seed: 5 });
      expect(await m.read(f.proof, f.device, 'mv2')).toMatchObject({ status: 'open', startedAt: 150 });
      // Another account learns nothing and closes nothing.
      expect(await m.markStarted(b, bd, 'mv1', 200, 'v2')).toEqual({ kind: 'not-found' });
      expect(await m.read(f.proof, f.device, 'mv1')).toMatchObject({ status: 'open' });
      // A deploy: the unmarked spare and the marked ticket can both no longer count.
      for (const id of ['mv1', 'mv2']) for (const now of [200, 210]) expect(await mark(id, now, 'v2'), id).toEqual({ kind: 'closed' });
      expect(await m.read(f.proof, f.device, 'mv1')).toMatchObject({ status: 'void', reason: 'version', closedAt: 200, startedAt: null, result: null });
      expect(await m.read(f.proof, f.device, 'mv2')).toMatchObject({ status: 'void', reason: 'version', closedAt: 200, startedAt: 150 });
      // The slots are free again. An online ticket has no start mark: refused as before, and left to its own requests.
      expect(await m.issue(f.proof, f.device, ticket('mv3'), 1)).toMatchObject({ kind: 'ok' });
      await m.issue(f.proof, f.device, ticket('mv4', 'online'), limits);
      expect(await mark('mv4', 200, 'v2')).toEqual({ kind: 'online' });
      expect(await m.read(f.proof, f.device, 'mv4')).toMatchObject({ status: 'open' });
    });

    it('1330 issueRanked stores both seats in one step, and a refused seat leaves no ticket on either account', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('ranked-pair');
      const host = { proof: f.proof, device: f.device, profileId: null, declared: declared() };
      const guest = { proof: b, device: bd, profileId: null, declared: declared('spiky') };
      const rt = (id: string) => ({ ...ticket(id, 'online'), ranked: true });
      // refusals first, each with the host at one open slot: a stored orphan would make the last issue below `too-many`
      expect(await m.issueRanked(host, { ...guest, profileId: 'missing' }, rt('rk1'), 150, 1)).toEqual({ kind: 'unknown-profile' });
      await expect(m.issueRanked(host, { ...guest, proof: { ...b, sessionHash: 'ended' } }, rt('rk2'), 150, 1)).rejects.toMatchObject({ code: 'unauthorized' });
      expect(await m.issueRanked(host, { ...guest, proof: f.proof, device: f.device }, rt('rk3'), 150, 1)).toEqual({ kind: 'same-account' });
      for (const id of ['rk1', 'rk2', 'rk3']) { expect(await m.read(f.proof, f.device, id)).toBeNull(); expect(await m.read(b, bd, id)).toBeNull(); }
      await withProfile(f, b, bd, 'theirs');
      const done = await m.issueRanked(host, { ...guest, profileId: 'theirs' }, rt('rk4'), 150, 1);
      expect(done).toMatchObject({ kind: 'ok', ticket: { id: 'rk4', ranked: true, status: 'open', accountId: f.proof.accountId, opponentAccountId: b.accountId, opponentProfileId: 'theirs', declared: declared(), opponentDeclared: declared('spiky'), joinedAt: 150 } });
      expect(await m.read(b, bd, 'rk4')).toMatchObject({ ranked: true, opponentAccountId: b.accountId });
      expect(await m.issueRanked(host, guest, rt('rk5'), 150, 1)).toEqual({ kind: 'too-many' });
      expect(await m.read(b, bd, 'rk5')).toBeNull();
      // the pass route's profile check
      expect(await m.ownsProfile(b, bd, 'theirs')).toBe(true);
      expect(await m.ownsProfile(b, bd, 'missing')).toBe(false);
      expect(await m.ownsProfile(f.proof, f.device, 'theirs')).toBe(false);
    });

    it('1363 voidOpen closes an open ticket as void, frees its open slot, and leaves a closed or unknown one alone', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('ranked-void');
      const host = { proof: f.proof, device: f.device, profileId: null, declared: declared() };
      const guest = { proof: b, device: bd, profileId: null, declared: declared('spiky') };
      const rt = (id: string) => ({ ...ticket(id, 'online'), ranked: true });
      await m.issueRanked(host, guest, rt('vo1'), 150, 1);
      expect(await m.issueRanked(host, guest, rt('vo2'), 150, 1)).toEqual({ kind: 'too-many' });
      expect(await m.voidOpen('vo1', 160)).toBe(true);
      expect(await m.read(f.proof, f.device, 'vo1')).toMatchObject({ status: 'void', reason: 'interrupted', closedAt: 160 });
      expect(await m.voidOpen('vo1', 170)).toBe(false);
      expect(await m.voidOpen('nope', 170)).toBe(false);
      expect(await m.issueRanked(host, guest, rt('vo3'), 180, 1)).toMatchObject({ kind: 'ok' });
    });

    it('binds a profile id only when the account\'s stored collection holds that profile', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-q');
      expect(await m.issue(f.proof, f.device, { ...ticket('p1', 'online'), profileId: 'mine', declared: declared('spiky') }, limits)).toEqual({ kind: 'unknown-profile' });
      await withProfile(f, f.proof, f.device, 'mine');
      expect(await m.issue(f.proof, f.device, { ...ticket('p1', 'online'), profileId: 'mine', declared: declared('spiky') }, limits)).toMatchObject({ kind: 'ok', ticket: { profileId: 'mine', declared: declared('spiky') } });
      const join = { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: 'mine', declared: declared('spiky') };
      expect(await m.join(b, bd, 'p1', join)).toEqual({ kind: 'unknown-profile' });
      expect(await m.read(f.proof, f.device, 'p1')).toMatchObject({ opponentAccountId: null });
      await withProfile(f, b, bd, 'theirs');
      expect(await m.join(b, bd, 'p1', { ...join, profileId: 'theirs' })).toMatchObject({ kind: 'ok', ticket: { opponentProfileId: 'theirs' } });
    });

    it('settles an online ticket when both seats agree and keeps exactly one result', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-o');
      await m.issue(f.proof, f.device, ticket('on1', 'online'), limits);
      expect(await m.commit(f.proof, f.device, 'on1', input(1, null))).toEqual({ kind: 'unjoined' });
      await m.join(b, bd, 'on1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
      expect(await m.commit(f.proof, f.device, 'on1', input(1, ok('on1', 'online')))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.commit(f.proof, f.device, 'on1', input(1, null))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      const settled = await m.commit(b, bd, 'on1', input(1, null));
      expect(settled).toEqual({ kind: 'verdict', verdict: { status: 'accepted', result: verified('on1', 'online') } });
      expect(await m.read(b, bd, 'on1')).toMatchObject({ status: 'settled', digest0: digest(1), digest1: digest(1), result: verified('on1', 'online') });
      expect(await m.commit(f.proof, f.device, 'on1', input(1, null))).toEqual(settled);
    });

    it('stores a different finished log of the other seat as a divergence, void after the objection time even past expiry', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-d');
      await m.issue(f.proof, f.device, ticket('on2', 'online'), limits);
      await m.join(b, bd, 'on2', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
      await m.commit(b, bd, 'on2', input(2, ok('on2', 'online')));
      expect(await m.commit(f.proof, f.device, 'on2', input(1, null))).toMatchObject({ kind: 'verify' });
      expect(await m.commit(f.proof, f.device, 'on2', input(1, ok('on2', 'online')))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.read(f.proof, f.device, 'on2')).toMatchObject({ status: 'open', digest0: digest(1), digest1: digest(2), diverged: { tick: 100, at: 200, firstSeat: 1 }, dueAt: 200 + 90_000 });
      // The ticket expired at 1100; it holds evidence, so the expiry no longer applies (design 9.5, rule 19).
      expect(await m.status(f.proof, f.device, 'on2', 200 + 89_999, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'open' });
      expect(await m.settleDue(200 + 90_000, 10, 'v1')).toBe(1);
      expect(await m.read(b, bd, 'on2')).toMatchObject({ status: 'void', reason: 'diverged', dueAt: null, closing: { rule: 6, diverged: { tick: 100 }, outlasted: null } });
    });

    it('2106 the sweep leaves a due ticket with a seat inside a pending deletion open and settles the others', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), c = await secondOther(f);
      // Two due divergent tickets of the harness account: seat 1 of `pd1` is `b`, whose deletion halts after its fence; `pd2`'s is `c`.
      for (const [id, seat] of [['pd1', b], ['pd2', c]] as const) {
        const device = await f.store.createDevice(`guest-${id}`);
        await m.issue(f.proof, f.device, ticket(id, 'online'), limits);
        await m.join(seat, device, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
        await m.commit(seat, device, id, input(2, ok(id, 'online')));
        await m.commit(f.proof, f.device, id, input(1, null));
        expect(await m.commit(f.proof, f.device, id, input(1, ok(id, 'online')))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      }
      expect(await f.auth.issueDeletion('delete-b', b, f.proof.now() + 100_000)).not.toBeNull();
      const halted = f.store.deletions.delete(b, 'delete-b', noJournal(), { beforePurge: async () => { throw new Error('halt after fence'); } });
      await expect(halted).rejects.toBeInstanceOf(DeletionPendingError);
      expect(await m.settleDue(200 + 90_000, 10, 'v1')).toBe(1);
      expect(await m.read(f.proof, f.device, 'pd1')).toMatchObject({ status: 'open', dueAt: 200 + 90_000 });
      expect(await m.read(f.proof, f.device, 'pd2')).toMatchObject({ status: 'void', reason: 'diverged' });
    });

    it('2222 the sweep settles the earliest-due ticket first, not the first-issued; equal due times go by ticket id', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-sweep-order');
      // Issue order sd-late, sd-early, te-b, te-a. A finished log at `now` is due at now + 90 s (its objection end).
      for (const [id, now] of [['sd-late', 400], ['sd-early', 300], ['te-b', 500], ['te-a', 500]] as const) {
        await m.issue(f.proof, f.device, { ...ticket(id, 'online'), expiresAt: 10_000_000 }, limits);
        await m.join(b, bd, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
        expect(await m.checkpoint(b, bd, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        expect(await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      }
      const state = async () => Object.fromEntries(await Promise.all(['sd-late', 'sd-early', 'te-b', 'te-a'].map(async id => [id, (await m.read(f.proof, f.device, id))?.status])));
      expect(await m.settleDue(500 + 90_000, 1, 'v1')).toBe(1);
      expect(await state()).toEqual({ 'sd-late': 'open', 'sd-early': 'settled', 'te-b': 'open', 'te-a': 'open' });
      expect(await m.settleDue(500 + 90_000, 1, 'v1')).toBe(1);
      expect(await state()).toEqual({ 'sd-late': 'settled', 'sd-early': 'settled', 'te-b': 'open', 'te-a': 'open' });
      expect(await m.settleDue(500 + 90_000, 1, 'v1')).toBe(1);
      expect(await state()).toEqual({ 'sd-late': 'settled', 'sd-early': 'settled', 'te-b': 'open', 'te-a': 'settled' });
    });

    it('2787 a due ticket whose stored evidence cannot be read is logged and left open; the sweep settles the ticket due after it', async () => {
      const lines: string[] = [];
      const log = vi.spyOn(console, 'error').mockImplementation((line: unknown) => { lines.push(String(line)); });
      try {
        const f = await make(), m = f.store.matches, b = await f.other(), bd = await f.store.createDevice('guest-unreadable');
        for (const [id, now] of [['ur1', 300], ['ur2', 301]] as const) {
          await m.issue(f.proof, f.device, { ...ticket(id, 'online'), expiresAt: 10_000_000 }, limits);
          await m.join(b, bd, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
          expect(await m.checkpoint(b, bd, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
          await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now }));
        }
        await corrupt(f, 'ur1');
        expect(await m.settleDue(301 + 90_000, 10, 'v1').catch((e: unknown) => e)).toBe(1);
        expect(await m.read(f.proof, f.device, 'ur1')).toMatchObject({ status: 'open' });
        expect(await m.read(f.proof, f.device, 'ur2')).toMatchObject({ status: 'settled', result: { ending: 'one-receipt' } });
        expect(lines.map(l => JSON.parse(l) as { event: string }).filter(l => l.event === 'sweep-skipped')).toEqual([{ event: 'sweep-skipped', ticket: 'ur1', why: 'error', code: 'TypeError' }]);
      } finally { log.mockRestore(); }
    });

    it('records the join time, presence and the receipt marker; a refused log clears the marker and leaves the ticket open', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-p');
      await m.issue(f.proof, f.device, { ...ticket('pr1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'pr1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.read(f.proof, f.device, 'pr1')).toMatchObject({ joinedAt: 200, seen: [null, null], received: [[], []], diverged: null, closing: null, evidenceAt: null });
      expect(await m.commit(f.proof, f.device, 'pr1', input(1, null, { digest: null, now: 300, receipt: 'r1' }))).toEqual({ kind: 'digest' });
      expect(await m.read(f.proof, f.device, 'pr1')).toMatchObject({ seen: [300, null], received: [[{ id: 'r1', at: 300, length: 100 }], []], evidenceAt: 300, dueAt: 300 + 30_000 });
      const bad: Outcome = { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } };
      expect(await m.commit(f.proof, f.device, 'pr1', input(1, bad, { now: 320, receipt: 'r1' }))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'checksum' } });
      // The marker goes; the first evidence stays, so the cap (300 + 10 min) is still due.
      expect(await m.read(f.proof, f.device, 'pr1')).toMatchObject({ status: 'open', digest0: null, seen: [320, null], received: [[], []], evidenceAt: 300, dueAt: 300 + 600_000 });
      expect(await m.checkpoint(b, bd, 'pr1', { tick: 9000, digest: lk(1), now: 330, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ahead' });
      expect(await m.status(b, bd, 'pr1', 340, 'v1', DEFAULT_ENDINGS)).toMatchObject({ seen: [320, 340] });
    });

    it('keeps each seat\'s latest checkpoints at server time; a repeat is stored once, a step back, a conflict or a tick too early is refused', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-c');
      await m.issue(f.proof, f.device, ticket('cp1', 'online'), limits);
      await m.issue(f.proof, f.device, ticket('cp2'), limits);
      const cp = (tick: number, n = 7, now = 300) => ({ tick, digest: lk(n), now, serverVersion: 'v1' });
      expect(await m.checkpoint(f.proof, f.device, 'cp1', cp(30), DEFAULT_ENDINGS)).toEqual({ kind: 'unjoined' });
      expect(await m.checkpoint(f.proof, f.device, 'cp2', cp(30), DEFAULT_ENDINGS)).toEqual({ kind: 'not-online' });
      await m.join(b, bd, 'cp1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(f.proof, f.device, 'cp1', cp(60), DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(f.proof, f.device, 'cp1', cp(90, 7, 305), DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(f.proof, f.device, 'cp1', cp(90, 7, 390), DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(b, bd, 'cp1', cp(90, 8, 310), DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(f.proof, f.device, 'cp1', cp(60), DEFAULT_ENDINGS)).toEqual({ kind: 'regress' });
      expect(await m.checkpoint(f.proof, f.device, 'cp1', cp(90, 9), DEFAULT_ENDINGS)).toEqual({ kind: 'conflict' });
      expect(await m.checkpoint(f.proof, f.device, 'cp1', cp(5010), DEFAULT_ENDINGS)).toEqual({ kind: 'ahead' });
      // Another link than the other seat's at tick 90: stored, and a divergence (design 9.2, rule 8).
      expect(await m.status(b, bd, 'cp1', 400, 'v1', DEFAULT_ENDINGS)).toMatchObject({
        status: 'open', dueAt: 310 + 90_000, mutual: null, diverged: { tick: 90, at: 310, firstSeat: 0 }, seen: [390, 400], // the refusals at 300 came after the repeat at 390: presence does not move back
        checkpoints: [[{ tick: 60, digest: lk(7), at: 300 }, { tick: 90, digest: lk(7), at: 305 }], [{ tick: 90, digest: lk(8), at: 310 }]],
      });
    });

    it('keeps the mutual state when a seat pushes its confirmation out of the ring with junk checkpoints', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-j');
      await m.issue(f.proof, f.device, { ...ticket('mj1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'mj1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      const lim = { ...DEFAULT_ENDINGS, allowanceTicks: 10_000 };
      expect(await m.checkpoint(f.proof, f.device, 'mj1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, lim)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(b, bd, 'mj1', { tick: 90, digest: lk(1090), now: 251, serverVersion: 'v1' }, lim)).toEqual({ kind: 'ok' });
      for (let i = 1; i <= 33; i++) expect(await m.checkpoint(f.proof, f.device, 'mj1', { tick: 90 + i * 30, digest: lk(i), now: 260 + i, serverVersion: 'v1' }, lim)).toEqual({ kind: 'ok' });
      const t = await m.status(b, bd, 'mj1', 400, 'v1', lim);
      expect(t?.checkpoints[0]).toHaveLength(32);
      expect(t?.checkpoints[0][0]?.tick).toBe(150);
      expect(t?.mutual).toEqual({ tick: 90, digest: lk(1090) });
    });

    it('refuses a log that contradicts the mutual state or its own seat\'s checkpoints, unstored; a checkpoint against the other seat\'s log is a divergence', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-k');
      await m.issue(f.proof, f.device, { ...ticket('ct1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'ct1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(f.proof, f.device, 'ct1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(b, bd, 'ct1', { tick: 90, digest: lk(1090), now: 251, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      const contradicts = { kind: 'verdict', verdict: { status: 'rejected', reason: 'contradicts' } };
      expect(await m.commit(f.proof, f.device, 'ct1', input(1, { ok: true, result: null, end: seatEnd(120, { at: 300, chain: chainOf(4, 1000, 90) }) }, { now: 300 }))).toEqual(contradicts);
      expect(await m.commit(f.proof, f.device, 'ct1', input(1, { ok: true, result: null, end: seatEnd(60, { at: 300 }) }, { now: 300, length: 60 }))).toEqual(contradicts);
      expect(await m.read(f.proof, f.device, 'ct1')).toMatchObject({ status: 'open', digest0: null, ends: [null, null], mutual: { tick: 90, digest: lk(1090) } });
      expect(await m.commit(f.proof, f.device, 'ct1', input(1, { ok: true, result: null, end: seatEnd(120, { at: 300 }) }, { now: 300 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.checkpoint(b, bd, 'ct1', { tick: 120, digest: lk(5), now: 310, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(b, bd, 'ct1', { tick: 120, digest: lk(1120), now: 311, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'conflict' }); // its own link there
      expect(await m.read(b, bd, 'ct1')).toMatchObject({ mutual: { tick: 90, digest: lk(1090) }, diverged: { tick: 120, at: 310, firstSeat: 0 }, seen: [300, 311] });
    });

    it('settles a finished log with a short tail when its objection time ends (R3), from a confirmation that came after the log', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-r');
      await m.issue(f.proof, f.device, { ...ticket('or1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'or1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.commit(f.proof, f.device, 'or1', input(1, ok('or1', 'online'), { now: 300 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      // The other seat's confirmation was in flight while the log was verified; checkpoints do not move the objection end.
      expect(await m.checkpoint(b, bd, 'or1', { tick: 90, digest: lk(1090), now: 310, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.status(f.proof, f.device, 'or1', 300 + 89_999, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'open', dueAt: 300 + 90_000, mutual: { tick: 90 } });
      expect(await m.settleDue(300 + 89_999, 10, 'v1')).toBe(0);
      expect(await m.settleDue(300 + 90_000, 10, 'v1')).toBe(1);
      expect(await m.settleDue(300 + 90_000, 10, 'v1')).toBe(0);
      expect(await m.status(b, bd, 'or1', 300 + 90_000, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'settled', dueAt: null, result: { ...verified('or1', 'online'), ending: 'one-receipt' }, closing: { rule: 3, tail: 10 } });
      expect(await m.commit(f.proof, f.device, 'or1', input(1, null))).toEqual({ kind: 'verdict', verdict: { status: 'accepted', result: { ...verified('or1', 'online'), ending: 'one-receipt' } } });
    });

    it('a shorter consistent objection does not lose at once; a divergent one without a mutual state voids the ticket after one window', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-o');
      for (const [id, confirm] of [['ob1', true], ['ob2', false]] as const) {
        await m.issue(f.proof, f.device, { ...ticket(id, 'online'), expiresAt: 10_000_000 }, limits);
        await m.join(b, bd, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
        if (confirm) expect(await m.checkpoint(b, bd, id, { tick: 30, digest: lk(1030), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        expect(await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now: 300 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
        const objection = await m.commit(b, bd, id, input(2, { ok: true, result: null, end: seatEnd(60, { chain: chainOf(2, 1000, confirm ? 90 : 30) }) }, { now: 310, length: 60 }));
        expect(objection).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
        const later = await m.status(b, bd, id, 310 + 90_000, 'v1', DEFAULT_ENDINGS);
        if (confirm) expect(later).toMatchObject({ status: 'settled', digest1: digest(2), result: { ending: 'one-receipt' }, closing: { rule: 3, tail: 40 } });
        else expect(later).toMatchObject({ status: 'void', reason: 'diverged', closing: { rule: 6 } });
      }
    });

    it('a departure: the staying seat wins with its own log once the other is silent for 90 s (R5); no point played is no result', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-l');
      for (const [id, score, sets, expected] of [
        ['dp1', [4, 2], [0, 0], { status: 'settled', result: { ending: 'departure', winner: 0, ticks: 120, score: [4, 2] }, closing: { rule: 5, outlasted: 1 } }],
        ['dp2', [1, 5], [0, 0], { status: 'settled', result: { ending: 'departure', winner: 0, score: [1, 5] } }],
        ['dp3', [0, 0], [0, 0], { status: 'void', reason: 'untouched' }],
      ] as const) {
        await m.issue(f.proof, f.device, { ...ticket(id, 'online'), expiresAt: 10_000_000 }, limits);
        await m.join(b, bd, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
        expect(await m.checkpoint(b, bd, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        const end = seatEnd(120, { end: { ...facts(120, [...score], [...sets], 1120), evidence: { sets: [...sets], score: [...score], setScores: [] } } });
        expect(await m.commit(f.proof, f.device, id, input(1, { ok: true, result: null, end }, { now: 300 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
        expect(await m.status(f.proof, f.device, id, 250 + 89_999, 'v1', DEFAULT_ENDINGS), id).toMatchObject({ status: 'open' });
        expect(await m.status(f.proof, f.device, id, 250 + 90_000, 'v1', DEFAULT_ENDINGS), id).toMatchObject(expected);
      }
    });

    it('a checkpoint that matches no stored state confirms nothing; against a log it is a divergence', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-u');
      await m.issue(f.proof, f.device, { ...ticket('un1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'un1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(b, bd, 'un1', { tick: 90, digest: lk(5), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(f.proof, f.device, 'un1', input(1, { ok: true, result: null, end: seatEnd(120) }, { now: 300 }));
      expect(await m.read(b, bd, 'un1')).toMatchObject({ mutual: null, diverged: { tick: 90, at: 300, firstSeat: 1 } });
      expect(await m.status(b, bd, 'un1', 300 + 90_000, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'void', reason: 'diverged' });
    });

    it('two different unfinished logs agree up to their last common chain link and diverge above it', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-t');
      await m.issue(f.proof, f.device, { ...ticket('tw1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'tw1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      await m.commit(f.proof, f.device, 'tw1', input(1, { ok: true, result: null, end: seatEnd(200, { events: [facts(70, [2, 1], [0, 0], 0)] }) }, { now: 300 }));
      await m.commit(b, bd, 'tw1', input(2, { ok: true, result: null, end: seatEnd(180, { chain: chainOf(6, 1000, 150), checksum: 9, end: facts(180, [2, 2], [0, 0], 9) }) }, { now: 310, length: 180 }));
      expect(await m.read(b, bd, 'tw1')).toMatchObject({ mutual: { tick: 120, digest: lk(1120) }, diverged: { tick: 150, at: 310, firstSeat: 0 } });
      // Seat 0 is silent for 90 s: the staying seat 1 wins with its own log (R5 comes before R6).
      expect(await m.status(b, bd, 'tw1', 300 + 90_000, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'settled', result: { ending: 'departure', ticks: 180, winner: 1, score: [2, 2] } });
    });

    it('settles the same unfinished log of both seats at the second as AFK when a side ran out of time', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-a');
      await m.issue(f.proof, f.device, { ...ticket('af1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'af1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      const end = seatEnd(3000, { at: 60_000, end: { ...facts(3000), lastActive: [2990, 100] } });
      expect(await m.commit(f.proof, f.device, 'af1', input(3, { ok: true, result: null, end }, { now: 60_000 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      const second = await m.commit(b, bd, 'af1', input(3, null, { now: 61_000 }));
      expect(second).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted', result: { ending: 'afk', basis: 'sets', winner: 0, ticks: 3000 } } });
      expect(await m.read(f.proof, f.device, 'af1')).toMatchObject({ status: 'settled', dueAt: null, mutual: { tick: 3000, digest: lk(4000) } });
    });

    it('voids a due ticket of another version in every entry point before any deadline decision', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-v');
      for (const id of ['vd1', 'vd2', 'vd3']) {
        await m.issue(f.proof, f.device, { ...ticket(id, 'online'), expiresAt: 10_000_000 }, limits);
        await m.join(b, bd, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
        expect(await m.checkpoint(b, bd, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now: 300 }));
      }
      const due = 300 + 90_000;
      expect(await m.settleDue(due, 10, 'v2')).toBe(3);
      for (const id of ['vd1', 'vd2', 'vd3']) expect(await m.read(f.proof, f.device, id)).toMatchObject({ status: 'void', reason: 'version', result: null });
      await m.issue(f.proof, f.device, { ...ticket('vd4', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'vd4', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      await m.commit(f.proof, f.device, 'vd4', input(1, ok('vd4', 'online'), { now: 300 }));
      expect(await m.checkpoint(b, bd, 'vd4', { tick: 90, digest: lk(1090), now: due, serverVersion: 'v2' }, DEFAULT_ENDINGS)).toEqual({ kind: 'void' });
      expect(await m.status(b, bd, 'vd4', due, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'void', reason: 'version' });
    });

    it('settles a due ticket once when a status read and the sweep run at the same time', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-x');
      await m.issue(f.proof, f.device, { ...ticket('cc1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'cc1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(b, bd, 'cc1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(f.proof, f.device, 'cc1', input(1, ok('cc1', 'online'), { now: 300 }));
      const due = 300 + 90_000;
      const [read, swept, other] = await Promise.all([m.status(f.proof, f.device, 'cc1', due, 'v1', DEFAULT_ENDINGS), m.settleDue(due, 10, 'v1'), m.status(b, bd, 'cc1', due, 'v1', DEFAULT_ENDINGS)]);
      expect(read).toMatchObject({ status: 'settled', result: { ending: 'one-receipt' } });
      expect(other).toMatchObject({ status: 'settled', result: { ending: 'one-receipt' } });
      expect(swept).toBeLessThanOrEqual(1);
      expect(f.store.matches === m).toBe(true);
    });

    it('the sweep reads the clock after the locks: a pending marker that ran out while it waited no longer holds the decision', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-sweep-clock');
      await m.issue(f.proof, f.device, { ...ticket('sc1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'sc1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(b, bd, 'sc1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(f.proof, f.device, 'sc1', input(1, ok('sc1', 'online'), { now: 300 }));
      // The other seat's upload started at 90 000: its marker holds the finished log's objection end (90 300) until 120 000.
      expect(await m.commit(b, bd, 'sc1', input(2, null, { digest: null, now: 90_000, receipt: 'r1' }))).toEqual({ kind: 'digest' });
      // Selected at 90 300, decided at the time read under the lock.
      expect(await m.settleDue(90_300, 10, 'v1', DEFAULT_ENDINGS, () => 120_001)).toBe(1);
      expect(await m.read(f.proof, f.device, 'sc1')).toMatchObject({ status: 'settled', result: { ending: 'one-receipt' } });
    });
    it('stores one result when two seats commit at the same time', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-r');
      await m.issue(f.proof, f.device, ticket('on3', 'online'), limits);
      await m.join(b, bd, 'on3', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
      const [x, y] = await Promise.all([m.commit(f.proof, f.device, 'on3', input(1, ok('on3', 'online'))), m.commit(b, bd, 'on3', input(1, ok('on3', 'online')))]);
      expect([x, y].map(r => r.kind === 'verdict' ? r.verdict.status : r.kind).sort()).toEqual(['accepted', 'pending']);
      expect(await m.read(f.proof, f.device, 'on3')).toMatchObject({ status: 'settled', result: verified('on3', 'online') });
    });

    it('settles a bot ticket once when the same account commits twice at the same time, and only one other log can lose', async () => {
      const f = await make(), m = f.store.matches;
      await m.issue(f.proof, f.device, ticket('c1'), limits);
      const [x, y, z] = await Promise.all([m.commit(f.proof, f.device, 'c1', input(1, ok('c1'))), m.commit(f.proof, f.device, 'c1', input(1, ok('c1'))), m.commit(f.proof, f.device, 'c1', input(2, ok('c1')))]);
      const results = [x, y, z].map(r => JSON.stringify(r));
      expect(results.filter(r => r.includes('accepted')).length).toBeGreaterThanOrEqual(1);
      const stored = await m.read(f.proof, f.device, 'c1');
      expect(stored!.status).toBe('settled');
      expect([digest(1), digest(2)].some(d => d.equals(stored!.digest0!))).toBe(true);
    });

    it('relay 5, point 1 and 6: nothing one seat sends moves or removes the cap; evidence ends the expiry for good', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-cap');
      for (const id of ['cap1', 'cap2']) {
        await m.issue(f.proof, f.device, ticket(id, 'online'), limits);
        await m.join(b, bd, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      }
      // cap1: the first receipt at 300, then a new receipt every 60 s whose verification never finishes (a 503 each time).
      expect(await m.commit(f.proof, f.device, 'cap1', input(1, null, { digest: null, now: 300, receipt: 'r0' }))).toEqual({ kind: 'digest' });
      for (let k = 1; k <= 9; k++) expect(await m.commit(f.proof, f.device, 'cap1', input(1, null, { digest: null, now: 300 + k * 60_000, receipt: `r${k}` }))).toEqual({ kind: 'digest' });
      expect(await m.status(b, bd, 'cap1', 300 + 599_999, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'open' });
      expect(await m.status(b, bd, 'cap1', 300 + 600_000, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'void', reason: 'unattested', closing: { rule: 7 } });
      // cap2: the first receipt at 300, its log refused at 320: the marker goes, the cap and the end of expiry stay.
      expect(await m.commit(f.proof, f.device, 'cap2', input(1, null, { digest: null, now: 300, receipt: 'r0' }))).toEqual({ kind: 'digest' });
      const bad: Outcome = { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } };
      expect(await m.commit(f.proof, f.device, 'cap2', input(1, bad, { now: 320, receipt: 'r0' }))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'checksum' } });
      // The ticket expired at 1100; it held evidence from 300 on, so a checkpoint at 2000 is still taken.
      expect(await m.checkpoint(b, bd, 'cap2', { tick: 30, digest: lk(1030), now: 2000, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.status(b, bd, 'cap2', 300 + 600_000, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'void', reason: 'unattested' });
    });

    it('relay 5, point 5: a refused request clears only its own marker; a queued objection still holds R3', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-ov');
      await m.issue(f.proof, f.device, { ...ticket('ov1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'ov1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(f.proof, f.device, 'ov1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(b, bd, 'ov1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.commit(f.proof, f.device, 'ov1', input(1, ok('ov1', 'online'), { now: 300 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.commit(b, bd, 'ov1', input(2, null, { digest: null, now: 300 + 80_000, receipt: 'bad' }))).toEqual({ kind: 'digest' });
      expect(await m.commit(b, bd, 'ov1', input(3, null, { digest: null, now: 300 + 85_000, receipt: 'good' }))).toEqual({ kind: 'digest' });
      const bad: Outcome = { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } };
      expect(await m.commit(b, bd, 'ov1', input(2, bad, { now: 300 + 86_000, receipt: 'bad' }))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'checksum' } });
      // R3 is due at 90 300; the corrected objection's marker (85 300) is younger than 30 s, so R3 waits.
      expect(await m.status(f.proof, f.device, 'ov1', 300 + 90_000, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'open' });
      expect(await m.status(f.proof, f.device, 'ov1', 300 + 115_000, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'settled', result: { ending: 'one-receipt' } });
    });

    it('relay 5, points 2 and 4: a replay of a stored log is presence; the other seat does not win R5 against it', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-rp');
      await m.issue(f.proof, f.device, { ...ticket('rp1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'rp1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(b, bd, 'rp1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.commit(f.proof, f.device, 'rp1', input(1, { ok: true, result: null, end: seatEnd(120) }, { now: 300, length: 120 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.commit(b, bd, 'rp1', input(2, { ok: true, result: null, end: seatEnd(150) }, { now: 300, length: 150 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      // Seat 1 retries its stored log at 60 s (both calls of a submit).
      expect(await m.commit(b, bd, 'rp1', input(2, null, { digest: null, now: 60_300, length: 150 }))).toEqual({ kind: 'digest' });
      expect(await m.commit(b, bd, 'rp1', input(2, null, { now: 60_300, length: 150 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.status(f.proof, f.device, 'rp1', 91_300, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'open', seen: [91_300, 60_300] });
    });

    it('relay 5, point 10: a seat\'s request counts as contact from its arrival; a returning seat is not closed out by its own request', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-rt');
      await m.issue(f.proof, f.device, { ...ticket('rt1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'rt1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(f.proof, f.device, 'rt1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.checkpoint(b, bd, 'rt1', { tick: 90, digest: lk(1090), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      // A finished log with a long tail (400 − 90 ticks): only R4 can settle it, against a silent seat.
      const long: Outcome = { ok: true, result: { ...verified('rt1', 'online'), ticks: 400 }, end: seatEnd(400, { finished: true }) };
      expect(await m.commit(f.proof, f.device, 'rt1', input(1, long, { now: 300, length: 400 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.status(f.proof, f.device, 'rt1', 90_260, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'open' }); // seat 1 outlasted, objection end not reached
      expect(await m.status(b, bd, 'rt1', 90_400, 'v1', DEFAULT_ENDINGS)).toMatchObject({ status: 'open', seen: [90_260, 90_400] });
    });

    it('relay 5, point 7: the AFK rule reads 30 s at the ticket\'s tick rate, as the client counts it in time', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-afk');
      for (const [id, speed, idle, expected] of [['as1', 0.75, 1400, 'settled'], ['as2', 1.5, 1740, 'open']] as const) {
        const t = ticket(id, 'online');
        await m.issue(f.proof, f.device, { ...t, rules: { ...t.rules, custom: { ...custom, on: true, speed } }, expiresAt: 10_000_000 }, limits);
        await m.join(b, bd, id, { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
        // Side 1 idle for `idle` ticks at the end: 31 s at 45 ticks/s (speed 0.75); 19 s at 90 ticks/s (speed 1.5).
        const end = seatEnd(3000, { end: { ...facts(3000), lastActive: [2990, 3000 - 1 - idle] } });
        expect(await m.commit(f.proof, f.device, id, input(3, { ok: true, result: null, end }, { now: 60_000, length: 3000 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
        await m.commit(b, bd, id, input(3, null, { now: 61_000, length: 3000 }));
        expect(await m.read(f.proof, f.device, id), id).toMatchObject({ status: expected });
      }
    });

    it('relay 5, point 8: a seat that contradicts its own checkpoint cannot settle with the other seat\'s log', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-eq');
      await m.issue(f.proof, f.device, { ...ticket('eq1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'eq1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.checkpoint(b, bd, 'eq1', { tick: 90, digest: lk(5), now: 250, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.commit(f.proof, f.device, 'eq1', input(1, ok('eq1', 'online'), { now: 300 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.commit(b, bd, 'eq1', input(1, null, { now: 310 }))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'contradicts' } });
      expect(await m.read(b, bd, 'eq1')).toMatchObject({ status: 'open', digest1: null, diverged: { tick: 90 } });
    });

    it('presence only rises: an older request handled after a newer one does not move seen back', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-mono');
      await m.issue(f.proof, f.device, { ...ticket('mo1', 'online'), expiresAt: 10_000_000 }, limits);
      await m.join(b, bd, 'mo1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      expect(await m.status(b, bd, 'mo1', 500, 'v1', DEFAULT_ENDINGS)).toMatchObject({ seen: [null, 500] });
      expect(await m.checkpoint(b, bd, 'mo1', { tick: 30, digest: lk(1030), now: 400, serverVersion: 'v1' }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      expect(await m.commit(b, bd, 'mo1', input(2, null, { digest: null, now: 450, receipt: 'r1' }))).toEqual({ kind: 'digest' });
      expect(await m.read(b, bd, 'mo1')).toMatchObject({ seen: [null, 500] });
      expect(await m.status(b, bd, 'mo1', 300, 'v1', DEFAULT_ENDINGS)).toMatchObject({ seen: [null, 500] });
    });

    it('relay 9: a request reads the clock after the lock, so a stale time cannot pass an expiry already answered', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-exp');
      await m.issue(f.proof, f.device, ticket('ex9', 'online'), limits); // expires at 1100
      await m.join(b, bd, 'ex9', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      // Captured at 1099 before the locks; another request answered `expired` at 1200 meanwhile.
      expect(await m.commit(f.proof, f.device, 'ex9', input(1, null, { digest: null, now: 1099, receipt: 'r1', clock: () => 1200 }))).toEqual({ kind: 'expired' });
      expect(await m.checkpoint(b, bd, 'ex9', { tick: 30, digest: lk(1030), now: 1099, serverVersion: 'v1', clock: () => 1200 }, DEFAULT_ENDINGS)).toEqual({ kind: 'expired' });
      expect(await m.read(f.proof, f.device, 'ex9')).toMatchObject({ status: 'open', evidenceAt: null, received: [[], []] });
    });

    it('final expiry: a submit that waited behind a status read answered after the expiry reads the clock after the lock', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-final');
      await m.issue(f.proof, f.device, ticket('fx1', 'online'), limits); // expires at 1100
      await m.join(b, bd, 'fx1', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
      let t = 1099, submit!: ReturnType<typeof m.commit>;
      // The status read takes the ticket first. Under its lock it reads the clock (after the expiry) and only then starts the submit,
      // captured at 1099, so the submit really queues behind it in both stores; the clock then moves to 1200. The submit's clock reads
      // `t` once it holds the lock, so it must see 1200 and never its captured 1099.
      const status = m.status(b, bd, 'fx1', 1099, 'v1', DEFAULT_ENDINGS, () => {
        submit = m.commit(f.proof, f.device, 'fx1', input(1, null, { digest: null, now: 1099, receipt: 'r1', clock: () => t }));
        return (t = 1200);
      });
      expect(await status).toMatchObject({ status: 'open', evidenceAt: null, received: [[], []] });
      expect(await submit).toEqual({ kind: 'expired' });
      expect(await m.read(f.proof, f.device, 'fx1')).toMatchObject({ status: 'open', evidenceAt: null, received: [[], []] });
    });

    it('a join reads the clock after the lock: a stale time cannot bind a ticket that expired, and joinedAt is the time under the lock', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-join-clock');
      await m.issue(f.proof, f.device, ticket('jc1', 'online'), limits); // expires at 1100
      await m.issue(f.proof, f.device, ticket('jc2', 'online'), limits);
      const join = { version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() };
      // Captured at 1099 before the locks; the clock reads 1200 once the join holds them.
      expect(await m.join(b, bd, 'jc1', { ...join, now: 1099, clock: () => 1200 })).toEqual({ kind: 'expired' });
      expect(await m.read(f.proof, f.device, 'jc1')).toMatchObject({ opponentAccountId: null, joinedAt: null });
      // The same stale time with the lock's time inside the window binds, and stores the lock's time.
      expect(await m.join(b, bd, 'jc2', { ...join, now: 50, clock: () => 300 })).toMatchObject({ kind: 'ok' });
      expect(await m.read(f.proof, f.device, 'jc2')).toMatchObject({ opponentAccountId: b.accountId, joinedAt: 300 });
    });

    it('a join that waited behind another request on the ticket judges expiry by the time after the wait', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-join-wait');
      await m.issue(f.proof, f.device, ticket('jw1', 'online'), limits); // expires at 1100
      let released = false, join: ReturnType<typeof m.join> | undefined;
      // The host's status read holds the ticket. Under its lock it starts the join (captured at 1099). On a store with row locks the join's
      // clock answers 1200 only once that status read has finished, so a clock read before the join holds every lock (the ticket row
      // included) sees 1099 and binds. The memory store has no wait: its clock answers 1200 from the start.
      const status = m.status(f.proof, f.device, 'jw1', 1099, 'v1', DEFAULT_ENDINGS, () => {
        join ??= m.join(b, bd, 'jw1', { now: 1099, clock: () => (released || !rowLocks ? 1200 : 1099), version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
        return 1099;
      }).then(t => { released = true; return t; });
      await status;
      expect(await join).toEqual({ kind: 'expired' });
      expect(await m.read(f.proof, f.device, 'jw1')).toMatchObject({ opponentAccountId: null, joinedAt: null });
    });

    it('a join at exactly the expiry second under the lock is expired', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-join-edge');
      await m.issue(f.proof, f.device, ticket('je1', 'online'), limits); // expires at 1100
      expect(await m.join(b, bd, 'je1', { now: 1099, clock: () => 1100, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() })).toEqual({ kind: 'expired' });
      expect(await m.join(b, bd, 'je1', { now: 1099, clock: () => 1099, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() })).toMatchObject({ kind: 'ok' });
    });

    it('a join that voids an open ticket of another version closes it at the time under the lock', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-join-void');
      await m.issue(f.proof, f.device, ticket('jv1', 'online'), limits);
      expect(await m.join(b, bd, 'jv1', { now: 50, clock: () => 700, version: 'v2', serverVersion: 'v2', profileId: null, declared: declared() })).toEqual({ kind: 'void' });
      expect(await m.read(f.proof, f.device, 'jv1')).toMatchObject({ status: 'void', closedAt: 700 });
    });

    it('a repeated join of the same seat keeps the first joinedAt', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-join-again');
      await m.issue(f.proof, f.device, ticket('jr1', 'online'), limits);
      const join = { now: 50, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() };
      expect(await m.join(b, bd, 'jr1', { ...join, clock: () => 300 })).toMatchObject({ kind: 'ok', ticket: { joinedAt: 300 } });
      expect(await m.join(b, bd, 'jr1', { ...join, clock: () => 400 })).toMatchObject({ kind: 'ok', ticket: { joinedAt: 300 } });
      expect(await m.read(f.proof, f.device, 'jr1')).toMatchObject({ joinedAt: 300 });
    });

    it('deletes sole-account tickets and keeps shared tickets without the deleted seat identity', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-x');
      await m.issue(f.proof, f.device, ticket('own'), limits);
      await m.commit(f.proof, f.device, 'own', input(1, ok('own')));
      await m.issue(b, bd, ticket('theirs', 'online'), limits);
      await m.join(f.proof, f.device, 'theirs', { now: 200, clock: () => 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
      await m.issue(b, bd, ticket('bystander'), limits);
      await m.deleteAllForAccount(f.proof.accountId);
      expect(await m.read(b, bd, 'theirs')).toMatchObject({ accountId: b.accountId, opponentAccountId: null, opponentDeclared: null });
      expect(await m.read(f.proof, f.device, 'own')).toBeNull();
      expect(await m.read(b, bd, 'bystander')).toMatchObject({ id: 'bystander' });
      await m.deleteAllForAccount(b.accountId);
      expect(await m.read(b, bd, 'theirs')).toBeNull();
    });
  });
}
