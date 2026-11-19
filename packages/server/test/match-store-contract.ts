import { expect, it } from 'vitest';
import type { MatchTicketMode, VerifiedResult } from '@wobble/shared';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { CommitInput, NewTicket, Outcome } from '../src/match-store';
import type { MatchDeclared } from '@wobble/shared';

const declared = (skin = 'plain', daily = '2026-11-19'): MatchDeclared =>
  ({ loadout: { skin, parts: ['headband:gold'], color: 'Grün', ball: 'ball:white' }, questPeriod: { daily, weekly: '2026-11-16' } });
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 };
const ticket = (id: string, mode: MatchTicketMode = 'bot', issuedAt = 100): NewTicket =>
  ({ id, profileId: null, declared: declared(), mode, rules: { mode, custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: 'v1', issuedAt, expiresAt: issuedAt + 1000 });
const verified = (id: string, mode: MatchTicketMode = 'bot'): VerifiedResult =>
  ({ ticketId: id, mode, version: 'v1', winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], ticks: 100, playSeconds: 2, checksum: 123 });
const ok = (id: string, mode: MatchTicketMode = 'bot'): Outcome => ({ ok: true, result: verified(id, mode) });
const digest = (n: number) => Buffer.alloc(32, n);
const input = (n: number, outcome: Outcome | null, over: Partial<CommitInput> = {}): CommitInput => ({ digest: digest(n), now: 200, serverVersion: 'v1', outcome, ...over });
const limits = 20;
type Harness = Awaited<ReturnType<typeof accountHarness>>;
/** Stores profile `id` in the account's synced collection (the client's first account save). */
async function withProfile(f: Harness, proof: Harness['proof'], device: string, id: string): Promise<void> {
  const deviceRevision = (await f.store.accounts.read(proof, device)).device.revision;
  const doc = { key: `profile:${id}` as const, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: 100 };
  await f.store.accounts.select(proof, device, { local: [doc], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
}

export function matchStoreContract(name: string, make: () => Promise<Awaited<ReturnType<typeof accountHarness>>>): void {
  contractSuite(`1078 ${name} match store contract`, () => {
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
      const join = { now: 200, version: 'v1', serverVersion: 'v1', profileId: 'p-guest', declared: declared('spiky') };
      expect(await m.join(b, bd, 'bot1', join)).toEqual({ kind: 'not-found' });
      expect(await m.join(b, bd, 'missing', join)).toEqual({ kind: 'not-found' });
      expect(await m.join(f.proof, f.device, 'o1', join)).toEqual({ kind: 'same-account' });
      expect(await m.join(b, bd, 'o1', { ...join, version: 'v0' })).toEqual({ kind: 'version' });
      // the joiner's own version differs from a current ticket: refused, the ticket stays open (a stale ticket voids: see below)
      expect(await m.join(b, bd, 'o1', { ...join, now: 5000 })).toEqual({ kind: 'expired' });
      const first = await m.join(b, bd, 'o1', join);
      expect(first).toMatchObject({ kind: 'ok', ticket: { id: 'o1', opponentAccountId: b.accountId, opponentProfileId: 'p-guest' } });
      expect(await m.join(b, bd, 'o1', join)).toEqual(first);
    });

    it('stores each seat\'s declared loadout and quest period as given, unverified, and never changes them on a repeat', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-decl');
      const issued = await m.issue(f.proof, f.device, ticket('dc1', 'online'), limits);
      expect(issued).toMatchObject({ kind: 'ok', ticket: { declared: declared(), opponentDeclared: null } });
      const join = { now: 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') };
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
      expect(await m.commit(f.proof, f.device, 'vo1', input(1, null, { serverVersion: 'v2', digest: null }))).toEqual({ kind: 'void' });
      const join = { now: 200, version: 'v2', serverVersion: 'v2', profileId: null, declared: declared() };
      expect(await m.join(b, bd, 'vo2', join)).toEqual({ kind: 'void' });
      expect(await m.join(b, bd, 'vo2', join)).toEqual({ kind: 'void' });
      expect(await m.read(f.proof, f.device, 'vo2')).toMatchObject({ status: 'void', opponentAccountId: null });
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
      const join = { now: 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') };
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
      expect(await m.commit(f.proof, f.device, 'v1', input(1, null, { serverVersion: 'v2' }))).toEqual({ kind: 'void' });
      expect(await m.commit(f.proof, f.device, 'v1', input(1, ok('v1'), { serverVersion: 'v2' }))).toEqual({ kind: 'void' });
      // void carries no penalty: no digest, no reject status or detail (the reason names the void cause), no result, and the slot is free again
      expect(await m.read(f.proof, f.device, 'v1')).toMatchObject({ status: 'void', reason: 'version', detail: null, digest0: null, digest1: null, result: null, closedAt: 200 });
      expect(await m.issue(f.proof, f.device, ticket('v2'), 2)).toMatchObject({ kind: 'ok' });
    });

    it('answers every state that needs no log before asking for its digest', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-p');
      await m.issue(f.proof, f.device, ticket('d1'), limits);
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

    it('binds a profile id only when the account\'s stored collection holds that profile', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-q');
      expect(await m.issue(f.proof, f.device, { ...ticket('p1', 'online'), profileId: 'mine', declared: declared('spiky') }, limits)).toEqual({ kind: 'unknown-profile' });
      await withProfile(f, f.proof, f.device, 'mine');
      expect(await m.issue(f.proof, f.device, { ...ticket('p1', 'online'), profileId: 'mine', declared: declared('spiky') }, limits)).toMatchObject({ kind: 'ok', ticket: { profileId: 'mine', declared: declared('spiky') } });
      const join = { now: 200, version: 'v1', serverVersion: 'v1', profileId: 'mine', declared: declared('spiky') };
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
      await m.join(b, bd, 'on1', { now: 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
      expect(await m.commit(f.proof, f.device, 'on1', input(1, ok('on1', 'online')))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      expect(await m.commit(f.proof, f.device, 'on1', input(1, null))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      const settled = await m.commit(b, bd, 'on1', input(1, null));
      expect(settled).toEqual({ kind: 'verdict', verdict: { status: 'accepted', result: verified('on1', 'online') } });
      expect(await m.read(b, bd, 'on1')).toMatchObject({ status: 'settled', digest0: digest(1), digest1: digest(1), result: verified('on1', 'online') });
      expect(await m.commit(f.proof, f.device, 'on1', input(1, null))).toEqual(settled);
    });

    it('closes an online ticket as rejected/disagree when the seats differ', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-d');
      await m.issue(f.proof, f.device, ticket('on2', 'online'), limits);
      await m.join(b, bd, 'on2', { now: 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
      await m.commit(b, bd, 'on2', input(2, ok('on2', 'online')));
      expect(await m.commit(f.proof, f.device, 'on2', input(1, null))).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'disagree' } });
      expect(await m.read(f.proof, f.device, 'on2')).toMatchObject({ status: 'rejected', reason: 'disagree', digest0: digest(1), digest1: digest(2) });
    });

    it('stores one result when two seats commit at the same time', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-r');
      await m.issue(f.proof, f.device, ticket('on3', 'online'), limits);
      await m.join(b, bd, 'on3', { now: 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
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

    it('deletes the tickets an account issued or was opponent of, with their results, and keeps the others', async () => {
      const f = await make(), m = f.store.matches;
      const b = await f.other(), bd = await f.store.createDevice('guest-x');
      await m.issue(f.proof, f.device, ticket('own'), limits);
      await m.commit(f.proof, f.device, 'own', input(1, ok('own')));
      await m.issue(b, bd, ticket('theirs', 'online'), limits);
      await m.join(f.proof, f.device, 'theirs', { now: 200, version: 'v1', serverVersion: 'v1', profileId: null, declared: declared('spiky') });
      await m.issue(b, bd, ticket('bystander'), limits);
      await m.deleteAllForAccount(f.proof.accountId);
      expect(await m.read(b, bd, 'theirs')).toBeNull();
      expect(await m.read(b, bd, 'bystander')).toMatchObject({ id: 'bystander' });
    });
  });
}
