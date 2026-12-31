import { memoryWorld } from '../src/memory-world';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { isReferralInvitationReply, isReferralsReply } from '@wobble/shared';
import { testApp } from './test-app';
import { memoryLedgerStore } from '../src/ledger';
import { loadAuthPolicy } from '../src/auth-config';
import { initializeDeletionJournal } from '../src/deletion-journal';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { DEFAULT_REFERRAL_CONFIG, type ReferralConfig } from '../src/config';
import { profileBody } from './quest-fixtures';
import { DeletionPendingError } from '../src/deletion-store';
import { result, ticket } from './referral-fixtures';

// Invite friends (#1703) over HTTP: the guest device's pending code, the inviter's list and the seen mark.
const origin = 'https://wobble-beach.gg', DAY = 86_400_000, GAMES = DEFAULT_REFERRAL_CONFIG.games;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

// #2502: a digits-only code is the same in either case and the generator can mint one, so the wrong-case checks seed the codes.
const seeded = () => { const codes = ['23456789', 'ABCD2345']; return (): string => codes.shift()!; };

async function fixture(config: ReferralConfig = DEFAULT_REFERRAL_CONFIG, newCode?: () => string) {
  const dir = await mkdtemp(join(tmpdir(), 'wobble-referral-')); const journalPath = join(dir, 'journal'); await initializeDeletionJournal(journalPath);
  let now = Date.UTC(2026, 10, 3), tickets = 0; const links: string[] = [];
  const ledger = memoryLedgerStore(), { store, auth } = memoryWorld(() => now, ledger, { referral: { config, newCode } }, { economyLive: true });
  await store.cutover.open(now - 10_000);
  const app = await testApp({ store, deletion: { journalPath }, now: () => now,
    auth: { store: auth, policy: loadAuthPolicy({ AUTH_REQUESTS_PER_ADDRESS: '20', AUTH_SESSION_PER_SESSION: '1000', AUTH_SESSION_PER_IP: '1000' }), mailer: { async sendSignOutCode(){},async sendLogin(_email, link) { links.push(link); } } } });
  closers.push(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  /** A signed-in account whose requests carry the device `bearer` (created here, not linked). */
  const login = async (email: string, bearer: string) => {
    const requested = await app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email } });
    const bound = String(requested.headers['set-cookie']).split(';')[0]!;
    const token = links.at(-1)!.split('=')[1]!.split('&')[0]!;
    const r = await app.inject({ method: 'POST', url: '/account/confirm', headers: { origin, 'x-wobble-confirm': '1', cookie: bound }, payload: { token } });
    const cookie = String(r.headers['set-cookie']).split(';')[0]!;
    const deviceId = await store.createDevice(hash(bearer));
    const proof: AccountProof = { accountId: r.json().accountId as string, sessionHash: hash(cookie.split('=')[1]!), now: () => now };
    return { proof, deviceId, headers: { origin, cookie, 'x-csrf-token': r.json().csrfToken as string, authorization: `Bearer ${bearer}` } as Record<string, string> };
  };
  type Who = Awaited<ReturnType<typeof login>>;
  /** Links the account's device with profile `p1` (the first device link binds a pending code). */
  const link = async (who: Who) => {
    const read = await store.accounts.read(who.proof, who.deviceId);
    await store.accounts.select(who.proof, who.deviceId, { local: [{ key: 'profile:p1', body: profileBody('p1'), updatedAt: now }], accountRevision: read.account?.revision ?? 0, deviceRevision: read.device.revision, choice: 'local' }, limits);
  };
  const publish = (who: Who, name: string) => app.inject({ method: 'PUT', url: '/account/board-entry', headers: who.headers, payload: { profileId: 'p1', name, country: 'DE', chosen: false } });
  const pending = (bearer: string | null, body: unknown) => app.inject({ method: 'PUT', url: '/v4/referral/pending', headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, payload: body as object });
  const read = (headers: Record<string, string>) => app.inject({ url: '/v4/account/referrals', headers });
  const invitation = (code: string, bearer?: string) => app.inject({ url: `/v4/referral/invitation/${code}`, headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });
  const seen = (headers: Record<string, string>) => app.inject({ method: 'POST', url: '/v4/account/referrals/seen', headers, payload: {} });
  /** Books one settled bot match of the account's profile `p1`, then runs the closing's `referral` step. */
  const play = (who: Who) => {
    const id = `t${++tickets}`;
    ledger.book(ticket(id, who.proof.accountId, 'p1', now - 1000), result(id), now, null, null);
    store.referrals.payoutNow(who.proof.accountId, now);
  };
  const remove = async (who: Who) => {
    await app.inject({ method: 'POST', url: '/account/delete-link', headers: who.headers, payload: {} });
    const token = links.at(-1)!.split('=')[1]!.split('&')[0]!;
    return app.inject({ method: 'POST', url: '/account/delete', headers: who.headers, payload: { token, confirm: true } });
  };
  /** An inviter with a linked device and a published board entry, and its code. */
  const inviter = async () => {
    const who = await login('inviter@example.com', 'inviter-device');
    await link(who); expect((await publish(who, 'Ines')).statusCode).toBe(200);
    const reply = await read(who.headers); expect(reply.statusCode).toBe(200);
    return { ...who, code: reply.json().code as string };
  };
  return { app, store, auth, login, link, publish, pending, read, invitation, seen, play, remove, inviter, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe('1703 PUT /v4/referral/pending', () => {
  it('keeps the first code of a guest device and stores nothing for an unknown code', async () => {
    const f = await fixture(), a = await f.inviter(), b = await f.login('second@example.com', 'second-device');
    const codeB = (await f.read(b.headers)).json().code as string;
    const guest = await f.store.createDevice(hash('guest'));
    expect((await f.pending('guest', { code: 'ZZZZZZZZ' })).statusCode).toBe(204);
    expect(f.store.referrals.pending(guest)).toBeNull();
    const first = await f.pending('guest', { code: a.code });
    expect(first.statusCode).toBe(204); expect(first.headers['cache-control']).toBe('no-store');
    f.advance(29 * DAY);
    expect((await f.pending('guest', { code: codeB })).statusCode).toBe(204);
    expect(f.store.referrals.pending(guest)?.code).toBe(a.code);
  });
  it('replaces an expired code with a later link, dated by the server clock', async () => {
    const f = await fixture(), a = await f.inviter(), b = await f.login('second@example.com', 'second-device');
    const codeB = (await f.read(b.headers)).json().code as string;
    const guest = await f.store.createDevice(hash('guest'));
    // 2475: a client cannot date the code; a body with its own `at` is refused and stores nothing.
    const dated = await f.pending('guest', { code: a.code, at: 0 });
    expect(dated.statusCode).toBe(400); expect(dated.json()).toEqual({ error: 'invalid-referral' });
    expect(f.store.referrals.pending(guest)).toBeNull();
    expect((await f.pending('guest', { code: a.code })).statusCode).toBe(204);
    f.advance(30 * DAY);
    expect((await f.pending('guest', { code: codeB })).statusCode).toBe(204);
    expect(f.store.referrals.pending(guest)).toEqual({ code: codeB, at: f.now() });
  });
  it('answers 409 not-a-guest for a device linked to an account', async () => {
    const f = await fixture(), a = await f.inviter();
    const r = await f.pending('inviter-device', { code: a.code });
    expect(r.statusCode).toBe(409); expect(r.json()).toEqual({ error: 'not-a-guest' });
  });
  it('refuses a missing or unknown device with 401 and a malformed code with 400', async () => {
    const f = await fixture(DEFAULT_REFERRAL_CONFIG, seeded()), a = await f.inviter(), b = await f.login('second@example.com', 'second-device');
    const lettered = (await f.read(b.headers)).json().code as string;
    expect([a.code, lettered]).toEqual(['23456789', 'ABCD2345']);
    expect((await f.pending(null, { code: a.code })).statusCode).toBe(401);
    expect((await f.pending('nobody', { code: a.code })).statusCode).toBe(401);
    await f.store.createDevice(hash('guest'));
    for (const body of [{}, { code: 'abc' }, { code: lettered.toLowerCase() }, { code: 'O0000000' }, { code: 12345678 }, { code: a.code, extra: 1 }]) {
      const r = await f.pending('guest', body); expect(r.statusCode, JSON.stringify(body)).toBe(400); expect(r.json()).toEqual({ error: 'invalid-referral' });
    }
    for (const code of [a.code, lettered]) { await f.store.createDevice(hash(`guest-${code}`)); expect((await f.pending(`guest-${code}`, { code })).statusCode, code).toBe(204); }
  });
});

describe('1703 GET /v4/account/referrals and POST .../seen', () => {
  it.each(['read', 'seen'] as const)('refuses %s with a device linked to another account, without marking paid referrals seen', async route => {
    const f = await fixture(), a = await f.inviter(), b = await f.login('other@example.com', 'other-device');
    expect((await f.pending('other-device', { code: a.code })).statusCode).toBe(204);
    await f.link(b);
    f.advance(1000);
    for (let i = 0; i < GAMES; i++) f.play(b);
    expect((await f.read(a.headers)).json().unseen).toBe(1);

    const refused = await f[route]({ ...a.headers, authorization: b.headers.authorization! });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: 'account-linked' });
    expect(refused.headers['cache-control']).toBe('no-store');
    expect((await f.read(a.headers)).json().unseen).toBe(1);
    expect((await f.read(b.headers)).statusCode).toBe(200);
    expect((await f.seen(b.headers)).statusCode).toBe(204);
  });

  it('returns the code, the invite link and an empty list for a new inviter', async () => {
    const f = await fixture(), a = await f.inviter();
    const r = await f.read(a.headers);
    expect(r.statusCode).toBe(200); expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toEqual({ code: a.code, link: `${origin}/?ref=${a.code}`, unseen: 0, rows: [] });
    expect(isReferralsReply(r.json())).toBe(true);
  });
  it('lists an invitee with name, date and games; seen clears unseen after the payout; a deleted invitee reads name null', async () => {
    const f = await fixture(), a = await f.inviter();
    expect((await f.pending('invitee-device', { code: a.code })).statusCode).toBe(401); // no device yet
    const invitee = await f.login('invitee@example.com', 'invitee-device');
    expect((await f.pending('invitee-device', { code: a.code })).statusCode).toBe(204);
    const boundAt = f.now();
    await f.link(invitee);
    expect((await f.read(a.headers)).json().rows).toEqual([{ name: null, invitedAt: boundAt, games: 0, needed: GAMES, paid: false }]);
    expect((await f.publish(invitee, 'Mia')).statusCode).toBe(200);
    f.advance(1000); f.play(invitee);
    expect((await f.read(a.headers)).json()).toMatchObject({ unseen: 0, rows: [{ name: 'Mia', invitedAt: boundAt, games: 1, needed: GAMES, paid: false }] });
    for (let i = 1; i < GAMES; i++) { f.advance(1000); f.play(invitee); }
    const paid = (await f.read(a.headers)).json();
    expect(paid).toMatchObject({ unseen: 1, rows: [{ name: 'Mia', games: GAMES, paid: true }] });
    expect(isReferralsReply(paid)).toBe(true);
    const marked = await f.seen(a.headers);
    expect(marked.statusCode).toBe(204); expect(marked.headers['cache-control']).toBe('no-store');
    expect((await f.read(a.headers)).json()).toMatchObject({ unseen: 0, rows: [{ name: 'Mia', paid: true }] });
    // The invitee's own list is empty: the rows belong to the inviter.
    expect((await f.read(invitee.headers)).json()).toMatchObject({ unseen: 0, rows: [] });
    expect((await f.remove(invitee)).statusCode).toBe(204);
    expect((await f.read(a.headers)).json().rows).toEqual([{ name: null, invitedAt: boundAt, games: GAMES, needed: GAMES, paid: true }]);
  });
  it('requires session and device; seen also requires CSRF and the allowed origin', async () => {
    const f = await fixture(), a = await f.inviter();
    const { authorization: _device, ...noDevice } = a.headers;
    for (const headers of [{}, { authorization: a.headers.authorization! }, noDevice, { ...a.headers, authorization: 'Bearer invalid' }] as Record<string, string>[]) {
      expect((await f.read(headers)).statusCode, JSON.stringify(Object.keys(headers))).toBe(401);
      expect((await f.seen(headers)).statusCode).toBe(401);
    }
    expect((await f.seen({ ...a.headers, 'x-csrf-token': '' })).statusCode).toBe(403);
    expect((await f.seen({ ...a.headers, origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await f.seen(a.headers)).statusCode).toBe(204);
  });
});

describe('1806 GET /v4/referral/invitation/:code', () => {
  it('answers the inviter board name and the configured gold without auth, field by field and not cached', async () => {
    const f = await fixture({ ...DEFAULT_REFERRAL_CONFIG, gold: 350 }), a = await f.inviter();
    const r = await f.invitation(a.code);
    expect(r.statusCode).toBe(200); expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toEqual({ name: 'Ines', gold: 350 });
    expect(isReferralInvitationReply(r.json())).toBe(true);
    expect(r.body).not.toContain(a.proof.accountId); expect(r.body).not.toContain('@');
  });
  it('answers name null for an inviter without a board entry', async () => {
    const f = await fixture(), b = await f.login('second@example.com', 'second-device');
    const code = (await f.read(b.headers)).json().code as string;
    const r = await f.invitation(code);
    expect(r.statusCode).toBe(200); expect(r.json()).toEqual({ name: null, gold: DEFAULT_REFERRAL_CONFIG.gold });
  });
  it('answers 404 unknown-referral for an unknown, malformed or deleted inviter code', async () => {
    const f = await fixture(DEFAULT_REFERRAL_CONFIG, seeded()), a = await f.inviter(), b = await f.login('second@example.com', 'second-device');
    const lettered = (await f.read(b.headers)).json().code as string;
    expect([a.code, lettered]).toEqual(['23456789', 'ABCD2345']);
    for (const code of [a.code, lettered]) expect((await f.invitation(code)).statusCode, code).toBe(200);
    for (const code of ['ZZZZZZZZ', 'abc', lettered.toLowerCase(), 'O0000000', `${a.code}2`]) {
      const r = await f.invitation(code);
      expect(r.statusCode, code).toBe(404); expect(r.json()).toEqual({ error: 'unknown-referral' }); expect(r.headers['cache-control']).toBe('no-store');
    }
    expect((await f.remove(a)).statusCode).toBe(204);
    const gone = await f.invitation(a.code);
    expect(gone.statusCode).toBe(404); expect(gone.json()).toEqual({ error: 'unknown-referral' });
  });
  it('answers 409 not-a-guest for a linked device and 409 kept for a device with an unexpired code; no or unknown device is asked', async () => {
    const f = await fixture(), a = await f.inviter(), ask = { name: 'Ines', gold: DEFAULT_REFERRAL_CONFIG.gold };
    const linked = await f.invitation(a.code, 'inviter-device');
    expect(linked.statusCode).toBe(409); expect(linked.json()).toEqual({ error: 'not-a-guest' }); expect(linked.headers['cache-control']).toBe('no-store');
    await f.store.createDevice(hash('guest'));
    expect((await f.invitation(a.code, 'guest')).json()).toEqual(ask);
    expect((await f.pending('guest', { code: a.code })).statusCode).toBe(204);
    const kept = await f.invitation(a.code, 'guest');
    expect(kept.statusCode).toBe(409); expect(kept.json()).toEqual({ error: 'kept' });
    for (const bearer of [undefined, 'nobody']) {
      const r = await f.invitation(a.code, bearer); expect(r.statusCode, String(bearer)).toBe(200); expect(r.json()).toEqual(ask);
    }
    f.advance(30 * DAY);
    const expired = await f.invitation(a.code, 'guest');
    expect(expired.statusCode).toBe(200); expect(expired.json()).toEqual(ask);
  });
  it('names no inviter who hid the entry or whose deletion is pending, and still asks with the gold', async () => {
    const f = await fixture({ ...DEFAULT_REFERRAL_CONFIG, gold: 350 }), a = await f.inviter();
    const hide = await f.app.inject({ method: 'PUT', url: '/account/board-entry/visibility', headers: a.headers, payload: { visibility: 'private' } });
    expect(hide.statusCode).toBe(200);
    const hidden = await f.invitation(a.code);
    expect(hidden.statusCode).toBe(200); expect(hidden.json()).toEqual({ name: null, gold: 350 });
    const d = await f.login('dora@example.com', 'dora-device');
    await f.link(d); expect((await f.publish(d, 'Dora')).statusCode).toBe(200);
    const code = (await f.read(d.headers)).json().code as string;
    expect((await f.invitation(code)).json()).toEqual({ name: 'Dora', gold: 350 });
    expect(await f.auth.issueDeletion('delete-dora', d.proof, f.now() + DAY)).not.toBeNull();
    const halted = f.store.deletions.delete(d.proof, 'delete-dora', { read: async () => [], append: async () => {} }, { beforePurge: async () => { throw new Error('halt after fence'); } });
    await expect(halted).rejects.toBeInstanceOf(DeletionPendingError);
    const deleting = await f.invitation(code);
    expect(deleting.statusCode).toBe(200); expect(deleting.json()).toEqual({ name: null, gold: 350 });
  });
});
