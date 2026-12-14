import { memoryWorld } from '../src/memory-world';
import { describe, expect, it } from 'vitest';
import { REFERRAL_CODE_ALPHABET, type MatchEnding } from '@wobble/shared';
import type { MemoryStoreOptions } from '../src/memory-store';
import { memoryLedgerStore } from '../src/ledger';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { DEFAULT_REFERRAL_CONFIG, loadReferralConfig } from '../src/config';
import { codeUnexpired } from '../src/referral-store';
import { result, ticket } from './referral-fixtures';
import { referralPayoutContract } from './referral-payout-contract';
import type { HeldSeats } from '../src/ending-counts';
import { profileBody } from './quest-fixtures';
import { reconcileProfile } from '../src/economy-reconcile';
import { DeletionPendingError } from '../src/deletion-store';

// Invite friends (#1703) on the memory stores: binding at the first device link, the payout after the invitee's settlement.
const DAY = 86_400_000, GOLD = DEFAULT_REFERRAL_CONFIG.gold, GAMES = DEFAULT_REFERRAL_CONFIG.games;

async function rig(economy: MemoryStoreOptions & { economyLive: boolean } = { referral: { config: DEFAULT_REFERRAL_CONFIG }, economyLive: true }, openEpoch = true) {
  let now = Date.UTC(2026, 10, 3), serial = 0;   // a Tuesday: no weekend factor
  const ledger = memoryLedgerStore(), { store, auth } = memoryWorld(() => now, ledger, { referral: economy.referral }, economy);
  if (openEpoch) await store.cutover.open(now - 10_000);
  /** A signed-in account with no device linked yet. */
  const account = async (): Promise<AccountProof> => {
    const n = ++serial;
    await auth.issue({ hash: `grant-${n}`, email: `p${n}@example.com`, accountId: null, expiresAt: now + 1e12, requestHash: 'r' }, now);
    const a = (await auth.redeem(`grant-${n}`, { hash: `session-${n}`, csrfHash: 'csrf', now, idleMs: 1e12, absoluteMs: 1e12, requestHash: 'r' }))!;
    return { accountId: a.accountId, sessionHash: `session-${n}`, now: () => now };
  };
  const device = (): Promise<string> => store.createDevice(`device-${++serial}`);
  /** Links `dev` to the account with the live profiles `ids` (the joining device's save wins). */
  const link = async (proof: AccountProof, dev: string, ids: string[] = ['p1']): Promise<void> => {
    const read = await store.accounts.read(proof, dev);
    const local = ids.map(id => ({ key: `profile:${id}` as const, body: profileBody(id), updatedAt: now }));
    await store.accounts.select(proof, dev, { local, accountRevision: read.account?.revision ?? 0, deviceRevision: read.device.revision, choice: 'local' }, limits);
  };
  let tickets = 0;
  /** Books one settled bot ticket of `profileId`, closed at `at` (default now), then runs the closing's `referral` step for its seats. */
  const play = (proof: AccountProof, profileId = 'p1', opts: { at?: number; ending?: MatchEnding; held?: HeldSeats; second?: [string, string]; id?: string } = {}): string => {
    const id = opts.id ?? `t${++tickets}`, at = opts.at ?? now;
    ledger.book(ticket(id, proof.accountId, profileId, at - 1000, opts.second ?? null), result(id, opts.ending), at, null, opts.held ?? null);
    for (const seat of new Set([proof.accountId, opts.second?.[0] ?? proof.accountId])) store.referrals.payoutNow(seat, at);
    return id;
  };
  const referralRows = async (accountId: string) => (await store.ledger.entries(accountId)).filter(e => e.source === 'referral');
  const deleteAccount = (accountId: string) => store.deletions.reconcile({ read: async () => [{ accountId, deviceHashes: [] }], append: async () => {} });
  /** An inviter with a linked device and profile `a1`, and a guest device that holds the inviter's code. */
  const invited = async () => {
    const inviter = await account();
    await link(inviter, await device(), ['a1']);
    const code = await store.referrals.code(inviter.accountId), guest = await device();
    expect(await store.referrals.setPending(guest, code, now)).toBe('stored');
    return { inviter, code, guest };
  };
  return { store, ledger, auth, account, device, link, play, referralRows, deleteAccount, invited, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe('referral config', () => {
  it('defaults to 200 gold, 3 matches, 30 days and reads each from env', () => {
    expect(DEFAULT_REFERRAL_CONFIG).toEqual({ gold: 200, games: 3, ttlDays: 30 });
    expect(loadReferralConfig({})).toEqual(DEFAULT_REFERRAL_CONFIG);
    expect(loadReferralConfig({ REFERRAL_GOLD: '50', REFERRAL_GAMES: '5', REFERRAL_TTL_DAYS: '7' })).toEqual({ gold: 50, games: 5, ttlDays: 7 });
    expect(() => loadReferralConfig({ REFERRAL_GAMES: '0' })).toThrow(/REFERRAL_GAMES/);
  });
});

describe('1822 the referral TTL rule', () => {
  it('keeps a code unexpired until exactly ttlDays after it was kept', () => {
    const day = 86_400_000;
    expect(codeUnexpired(1_000, 1_000, 7)).toBe(true);
    expect(codeUnexpired(1_000, 1_000 + 7 * day - 1, 7)).toBe(true);
    expect(codeUnexpired(1_000, 1_000 + 7 * day, 7)).toBe(false);
  });
});

describe('referral codes and pending codes', () => {
  it('mints one stable 8-character code per account from the unambiguous alphabet', async () => {
    const r = await rig(), a = await r.account(), b = await r.account();
    const code = await r.store.referrals.code(a.accountId);
    expect(code).toMatch(new RegExp(`^[${REFERRAL_CODE_ALPHABET}]{8}$`));
    expect(code).not.toMatch(/[0O1I]/);
    expect(await r.store.referrals.code(a.accountId)).toBe(code);
    expect(await r.store.referrals.code(b.accountId)).not.toBe(code);
    expect(await r.store.referrals.invitation(code, null, 0)).not.toBeNull();
    expect(await r.store.referrals.invitation('ZZZZZZZZ', null, 0)).toBeNull();
  });

  it('keeps the first code for the TTL, then takes a later one; refuses unknown codes and linked devices', async () => {
    const r = await rig(), one = await r.account(), two = await r.account();
    const c1 = await r.store.referrals.code(one.accountId), c2 = await r.store.referrals.code(two.accountId), guest = await r.device();
    expect(await r.store.referrals.setPending(guest, 'ZZZZZZZZ', r.now())).toBe('unknown-code');
    expect(await r.store.referrals.setPending(guest, c1, r.now())).toBe('stored');
    expect(await r.store.referrals.setPending(guest, c2, r.now() + 29 * DAY)).toBe('kept');
    expect(r.store.referrals.pending(guest)).toEqual({ code: c1, at: r.now() });
    expect(await r.store.referrals.setPending(guest, c2, r.now() + 31 * DAY)).toBe('stored');
    expect(r.store.referrals.pending(guest)).toEqual({ code: c2, at: r.now() + 31 * DAY });
    const linked = await r.device();
    await r.link(one, linked);
    expect(await r.store.referrals.setPending(linked, c2, r.now())).toBe('not-a-guest');
    expect(await r.store.referrals.setPending('dev-none', c2, r.now())).toBe('unknown-device');
  });
});

describe('1806 the invitation of a code', () => {
  it('names the inviter by its board entry, null without one, with the configured gold', async () => {
    const r = await rig({ referral: { config: { ...DEFAULT_REFERRAL_CONFIG, gold: 350 } }, economyLive: true }), named = await r.account(), nameless = await r.account();
    const code = await r.store.referrals.code(named.accountId);
    expect(await r.store.referrals.invitation(code, null, r.now())).toEqual({ name: null, gold: 350 });
    await r.store.boardEntries.publish(named, await r.device(), { profileId: 'p1', name: 'Ines', country: 'DE', chosen: true });
    expect(await r.store.referrals.invitation(code, null, r.now())).toEqual({ name: 'Ines', gold: 350 });
    expect(await r.store.referrals.invitation(await r.store.referrals.code(nameless.accountId), null, r.now())).toEqual({ name: null, gold: 350 });
  });
  it('names no inviter whose entry is hidden or whose deletion is pending (the leaderboard rule); the code still asks', async () => {
    const r = await rig({ referral: { config: { ...DEFAULT_REFERRAL_CONFIG, gold: 350 } }, economyLive: true }), hidden = await r.account(), deleting = await r.account();
    const hd = await r.device(), dd = await r.device();
    await r.store.boardEntries.publish(hidden, hd, { profileId: 'p1', name: 'Hana', country: 'DE', chosen: true });
    await r.store.boardEntries.publish(deleting, dd, { profileId: 'p1', name: 'Dora', country: 'DE', chosen: true });
    const hiddenCode = await r.store.referrals.code(hidden.accountId), deletingCode = await r.store.referrals.code(deleting.accountId);
    expect(await r.store.referrals.invitation(hiddenCode, null, r.now())).toEqual({ name: 'Hana', gold: 350 });
    expect(await r.store.referrals.invitation(deletingCode, null, r.now())).toEqual({ name: 'Dora', gold: 350 });
    await r.store.boardEntries.setVisibility(hidden, hd, 'private');
    expect(await r.store.referrals.invitation(hiddenCode, null, r.now())).toEqual({ name: null, gold: 350 });
    expect(await r.auth.issueDeletion('delete-dora', deleting, r.now() + DAY)).not.toBeNull();
    const halted = r.store.deletions.delete(deleting, 'delete-dora', { read: async () => [], append: async () => {} }, { beforePurge: async () => { throw new Error('halt after fence'); } });
    await expect(halted).rejects.toBeInstanceOf(DeletionPendingError);
    expect(await r.store.referrals.invitation(deletingCode, null, r.now())).toEqual({ name: null, gold: 350 });
  });
  it('is null for an unknown, malformed or retired code', async () => {
    // #2500: a digits-only code is the same in either case; the generator can mint one, so the test fixes the codes.
    const codes = ['23456789', 'ABCD2345'], newCode = (): string => codes.shift()!;
    const r = await rig({ referral: { config: DEFAULT_REFERRAL_CONFIG, newCode }, economyLive: true }), inviter = await r.account(), code = await r.store.referrals.code(inviter.accountId);
    const lettered = await r.store.referrals.code((await r.account()).accountId);
    expect(await r.store.referrals.invitation(lettered, null, r.now())).not.toBeNull();
    for (const c of ['ZZZZZZZZ', 'abc', lettered.toLowerCase(), '']) expect(await r.store.referrals.invitation(c, null, r.now()), c).toBeNull();
    await r.deleteAccount(inviter.accountId);
    expect(await r.store.referrals.invitation(code, null, r.now())).toBeNull();
  });
  it('answers not-a-guest for a linked device and kept for a device with an unexpired code; asks an unknown or fresh device', async () => {
    const r = await rig(), { inviter, code, guest } = await r.invited(), linked = await r.device();
    await r.link(inviter, linked);
    const ask = { name: null, gold: GOLD };
    expect(await r.store.referrals.invitation(code, linked, r.now())).toBe('not-a-guest');
    expect(await r.store.referrals.invitation(code, guest, r.now())).toBe('kept');
    expect(await r.store.referrals.invitation(code, await r.device(), r.now())).toEqual(ask);
    expect(await r.store.referrals.invitation(code, 'nobody', r.now())).toEqual(ask);
    expect(await r.store.referrals.invitation(code, null, r.now())).toEqual(ask);
    r.advance(30 * DAY - 1);
    expect(await r.store.referrals.invitation(code, guest, r.now())).toBe('kept');
    r.advance(1);
    expect(await r.store.referrals.invitation(code, guest, r.now())).toEqual(ask);
    expect(await r.store.referrals.invitation('ZZZZZZZZ', linked, r.now())).toBeNull();
  });
});

describe('binding at the first device link', () => {
  it.each([false, true])('binds a new account and clears the device code (imported receipt: %s)', async imported => {
    const r = await rig(), { inviter, guest } = await r.invited(), invitee = await r.account();
    if (imported) r.ledger.post(invitee.accountId, 'p1', () => ({ result: undefined, entries: [{ ticketId: 'first-win', accountId: invitee.accountId, profileId: 'p1', source: 'first-win', gold: 0, xp: 0, economyVersion: 3, bookedAt: r.now() }] }));
    await r.link(invitee, guest);
    expect(await r.store.referrals.list(inviter.accountId)).toEqual([{ name: null, invitedAt: r.now(), games: 0, needed: GAMES, paid: false, seen: false }]);
    expect(r.store.referrals.pending(guest)).toBeNull();
  });

  it('does not bind the owner of the code', async () => {
    const r = await rig(), self = await r.account(), guest = await r.device();
    const code = await r.store.referrals.code(self.accountId);
    await r.store.referrals.setPending(guest, code, r.now());
    await r.link(self, guest);
    expect(await r.store.referrals.list(self.accountId)).toEqual([]);
    expect(r.store.referrals.pending(guest)).toBeNull();
  });

  it('does not bind an expired code', async () => {
    const r = await rig(), { inviter, guest } = await r.invited(), invitee = await r.account();
    r.advance(DEFAULT_REFERRAL_CONFIG.ttlDays * DAY + 1);
    await r.link(invitee, guest);
    expect(await r.store.referrals.list(inviter.accountId)).toEqual([]);
    expect(r.store.referrals.pending(guest)).toBeNull();
  });

  it('does not bind an account that linked a device before', async () => {
    const r = await rig(), { inviter, guest } = await r.invited(), invitee = await r.account();
    await r.link(invitee, await r.device());
    await r.link(invitee, guest);
    expect(await r.store.referrals.list(inviter.accountId)).toEqual([]);
    expect(r.store.referrals.pending(guest)).toBeNull();
  });

  it('credits the first code a guest was sent, not a second one', async () => {
    const r = await rig(), { inviter, guest } = await r.invited(), other = await r.account(), invitee = await r.account();
    expect(await r.store.referrals.setPending(guest, await r.store.referrals.code(other.accountId), r.now())).toBe('kept');
    await r.link(invitee, guest);
    expect(await r.store.referrals.list(inviter.accountId)).toHaveLength(1);
    expect(await r.store.referrals.list(other.accountId)).toEqual([]);
  });
});

describe('payout after the invitee settlement', () => {
  async function bound(openEpoch = true) {
    const r = await rig(undefined, openEpoch), base = await r.invited(), invitee = await r.account();
    await r.link(invitee, base.guest);
    r.advance(1000);
    return { r, ...base, invitee };
  }

  it('pays nothing after 2 matches and books 200 gold to both sides at the 3rd', async () => {
    const { r, inviter, invitee } = await bound();
    for (let i = 1; i < GAMES; i++) r.play(invitee);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: GAMES - 1, paid: false });
    r.play(invitee);
    const [mine] = await r.referralRows(inviter.accountId), [theirs] = await r.referralRows(invitee.accountId);
    expect(mine).toMatchObject({ source: 'referral', gold: GOLD, xp: 0, profileId: 'a1' });
    expect(theirs).toMatchObject({ source: 'referral', gold: GOLD, xp: 0, profileId: 'p1' });
    const id = /^referral:(.+)$/.exec(mine!.ticketId!)![1]!;
    expect(mine!.requestId).toBe(`referral/${id}`);
    expect(theirs).toMatchObject({ ticketId: `referral:${id}`, requestId: `referral/${id}` });
    expect((await r.store.ledger.balance(inviter.accountId, 'a1'))!.gold).toBe(GOLD);
    const paid = (await r.store.ledger.entries(invitee.accountId)).reduce((n, e) => n + e.gold, 0);
    expect((await r.store.ledger.balance(invitee.accountId, 'p1'))!.gold).toBe(paid);
    expect((await r.store.ledger.profileEconomy(inviter.accountId, 'a1')).gold).toBe(GOLD);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: GAMES, paid: true, seen: false });
  });

  it.each([false, true])('keeps shadow rewards unpaid and pays once at the next match after the switch (open epoch: %s)', async openEpoch => {
    const economy = { referral: { config: DEFAULT_REFERRAL_CONFIG }, economyLive: false };
    const r = await rig(economy, openEpoch), { inviter, guest } = await r.invited(), invitee = await r.account();
    await r.link(invitee, guest);
    r.advance(1000);
    for (let i = 0; i < GAMES; i++) r.play(invitee);
    expect(await r.store.referrals.payoutIfDue(invitee.accountId, r.now())).toBe(false);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ games: GAMES, paid: false, seen: false }]);
    economy.economyLive = true;
    if (!openEpoch) await r.store.cutover.open(r.now());
    r.advance(2000);
    r.play(invitee);
    r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toMatchObject([{ gold: GOLD }]);
    expect(await r.referralRows(invitee.accountId)).toMatchObject([{ gold: GOLD }]);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ paid: true }]);
  });

  it('waits for an open epoch even when the economy switch is on', async () => {
    const { r, inviter, invitee } = await bound(false);
    for (let i = 0; i < GAMES; i++) r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ paid: false }]);
  });

  it('pays once: a repeat booking and later matches book nothing more', async () => {
    const { r, inviter, invitee } = await bound();
    const ids = Array.from({ length: GAMES }, () => r.play(invitee));
    r.play(invitee, 'p1', { id: ids[GAMES - 1]! });
    r.play(invitee);
    expect(await r.store.referrals.payoutIfDue(invitee.accountId, r.now())).toBe(false);
    expect(await r.referralRows(inviter.accountId)).toHaveLength(1);
    expect(await r.referralRows(invitee.accountId)).toHaveLength(1);
  });

  it('counts distinct tickets, not rows: a two-seat local ticket counts once', async () => {
    const { r, inviter, invitee } = await bound();
    for (let i = 1; i < GAMES; i++) r.play(invitee, 'p1', { second: [invitee.accountId, 'p2'] });
    expect((await r.store.ledger.entries(invitee.accountId)).filter(e => e.source === 'match')).toHaveLength(2 * (GAMES - 1));
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
  });

  it('does not count held, afk or departure endings', async () => {
    const { r, inviter, invitee } = await bound();
    r.play(invitee, 'p1', { held: [true, false] });
    r.play(invitee, 'p1', { ending: 'afk' });
    r.play(invitee, 'p1', { ending: 'departure' });
    expect((await r.store.ledger.entries(invitee.accountId)).some(e => e.source === 'match')).toBe(false);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: 0, paid: false });
  });

  it('does not count a ticket booked with a time before the binding', async () => {
    const { r, inviter, invitee } = await bound();
    r.play(invitee, 'p1', { at: r.now() - 5000 });
    for (let i = 1; i < GAMES; i++) r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toHaveLength(1);
  });

  it('waits for an inviter without a profile and pays at the next invitee match', async () => {
    const r = await rig(), inviter = await r.account(), guest = await r.device(), invitee = await r.account();
    await r.store.referrals.setPending(guest, await r.store.referrals.code(inviter.accountId), r.now());
    await r.link(invitee, guest);
    r.advance(1000);
    for (let i = 0; i < GAMES; i++) r.play(invitee);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: GAMES, paid: false });
    await r.link(inviter, await r.device(), ['a9']);
    r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toMatchObject([{ profileId: 'a9', gold: GOLD }]);
    expect(await r.referralRows(invitee.accountId)).toHaveLength(1);
  });

  it.each([true, false])('prefers the latest paid profile, then the account profile, then the board (paid row: %s)', async hasPaid => {
    const r = await rig(), { inviter, guest } = await r.invited(), invitee = await r.account();
    await r.store.boardEntries.publish(inviter, await r.device(), { profileId: 'bp', name: 'Bea', country: 'DE', chosen: true });
    if (hasPaid) {
      r.play(inviter, 'old');
      r.play(inviter, 'lp');
      r.play(inviter, 'held', { held: [true, false] });
    }
    r.ledger.post(inviter.accountId, 'imported', () => ({ result: undefined, entries: [{ ticketId: 'first-win', accountId: inviter.accountId, profileId: 'imported', source: 'first-win', gold: 0, xp: 0, economyVersion: 3, bookedAt: r.now() }] }));
    await r.link(invitee, guest);
    r.advance(1000);
    for (let i = 0; i < GAMES; i++) r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toMatchObject([{ profileId: hasPaid ? 'lp' : 'a1', gold: GOLD }]);
  });

  it('pays an inviter without a saved collection on its latest paid profile, else its board-entry profile', async () => {
    const r = await rig(), ledgerInviter = await r.account(), boardInviter = await r.account();
    for (const [inviter, prepare] of [
      [ledgerInviter, () => { r.play(ledgerInviter, 'old'); r.play(ledgerInviter, 'lp'); }],
      [boardInviter, async () => { await r.store.boardEntries.publish(boardInviter, await r.device(), { profileId: 'bp', name: 'Bea', country: 'DE', chosen: true }); }],
    ] as const) {
      await prepare();
      const guest = await r.device(), invitee = await r.account();
      await r.store.referrals.setPending(guest, await r.store.referrals.code(inviter.accountId), r.now());
      await r.link(invitee, guest);
      r.advance(1000);
      for (let i = 0; i < GAMES; i++) r.play(invitee);
    }
    expect(await r.referralRows(ledgerInviter.accountId)).toMatchObject([{ profileId: 'lp', gold: GOLD }]);
    expect(await r.referralRows(boardInviter.accountId)).toMatchObject([{ profileId: 'bp', gold: GOLD }]);
  });

  it('shows the invitee board name and marks paid rows seen', async () => {
    const { r, inviter, invitee, guest } = await bound();
    await r.store.boardEntries.publish(invitee, guest, { profileId: 'p1', name: 'Kim', country: 'DE', chosen: true });
    for (let i = 0; i < GAMES; i++) r.play(invitee);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ name: 'Kim', paid: true, seen: false });
    await r.store.referrals.markSeen(inviter.accountId, r.now());
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ seen: true });
  });
});

describe('deletion of either side', () => {
  it('an invitee deleted before the payout keeps the row without a name and never pays', async () => {
    const r = await rig(), { inviter, guest } = await r.invited(), invitee = await r.account();
    await r.link(invitee, guest);
    await r.store.boardEntries.publish(invitee, guest, { profileId: 'p1', name: 'Kim', country: 'DE', chosen: true });
    r.advance(1000);
    for (let i = 1; i < GAMES; i++) r.play(invitee);
    await r.deleteAccount(invitee.accountId);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: null, paid: false }]);
    r.play(invitee);
    expect(await r.store.referrals.payoutIfDue(invitee.accountId, r.now())).toBe(false);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
  });

  it('an inviter keeps the gold after the invitee is deleted', async () => {
    const r = await rig(), { inviter, guest } = await r.invited(), invitee = await r.account();
    await r.link(invitee, guest);
    r.advance(1000);
    for (let i = 0; i < GAMES; i++) r.play(invitee);
    await r.deleteAccount(invitee.accountId);
    expect(await r.referralRows(inviter.accountId)).toHaveLength(1);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: null, paid: true }]);
  });

  it('an inviter deleted before the payout takes its rows and code along; the invitee is never paid', async () => {
    const r = await rig(), { inviter, guest, code } = await r.invited(), invitee = await r.account();
    await r.link(invitee, guest);
    r.advance(1000);
    await r.deleteAccount(inviter.accountId);
    for (let i = 0; i < GAMES; i++) r.play(invitee);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect(await r.store.referrals.list(inviter.accountId)).toEqual([]);
    expect(await r.store.referrals.invitation(code, null, 0)).toBeNull();
  });
});

describe('referral gold in the economy reports', () => {
  const baseline = { gold: 100, xp: 50, inventory: [], goldEarned: 100, rewardLevel: 1, achClaims: {}, questReceipts: [], ledgerThrough: 0, takenAt: 1 };
  const client = { gold: 100, xp: 50, inventory: [], goldEarned: 100, rewardLevel: 1, achClaims: {}, claimedQuests: {} };

  it('reconcile shows no drift for referral gold, which only the server books', () => {
    const rows = [{ source: 'referral' as const, gold: GOLD, xp: 0, itemId: null, requestId: 'referral/1' }];
    expect(reconcileProfile({ accountId: 'a', profileId: 'p', baseline, client, rows, receipts: new Set(), quests: null })).toEqual([]);
  });
});

referralPayoutContract('memory', async () => {
  let clock = Date.UTC(2026, 10, 3);
  const { store, auth } = memoryWorld(() => clock, memoryLedgerStore(), { referral: { config: DEFAULT_REFERRAL_CONFIG } }, { economyLive: true });
  return { store, auth, setClock: at => { clock = at; } };
});
