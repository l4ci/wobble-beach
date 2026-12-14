import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REFERRAL_CODE_ALPHABET } from '@wobble/shared';
import { createPool, migrate } from '../src/db';
import { DEFAULT_POOL_CONFIG, DEFAULT_REFERRAL_CONFIG } from '../src/config';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as saveLimits, type AccountProof } from '../src/account-save-store';
import { pgReferralStore } from '../src/pg-referral-store';
import { input, limits, ok, ticket } from './ledger-contract';
import { profileBody } from './quest-fixtures';
import { referralPayoutContract } from './referral-payout-contract';

// Invite friends (#1703) on PostgreSQL: the rules of referral.test.ts (memory) on migration 043, the binding inside the account
// save's linking transaction, the payout in its own transaction after the invitee's settlement commits, and the purge.
let pool: pg.Pool, quick: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); quick = createPool(process.env.DATABASE_URL, undefined, { ...DEFAULT_POOL_CONFIG, statementTimeoutMs: 1_500 }); });
afterAll(async () => {
  await quick.end();
  // Other shared-schema suites reset accounts, not epochs: leaving ours open turns their tickets into preopen rows.
  await pool.query('TRUNCATE economy_epochs,economy_openings CASCADE');
  await pool.end();
});

const DAY = 86_400_000, GOLD = DEFAULT_REFERRAL_CONFIG.gold, GAMES = DEFAULT_REFERRAL_CONFIG.games;

async function rig(db: pg.Pool = pool, economy = { economyLive: true }, openEpoch = true) {
  await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,match_tickets,referral_codes,referrals,economy_epochs,economy_openings CASCADE');
  let now = Date.UTC(2026, 10, 3), serial = 0, tickets = 0;   // a Tuesday: no weekend factor
  const store = pgStore(db, {}, economy), auth = pgAuthStore(db), devices = new Map<string, string>();
  if (openEpoch) await store.cutover.open(now - 10_000);
  const account = async (): Promise<AccountProof> => {
    const n = ++serial;
    await auth.issue({ hash: `grant-${n}`, email: `p${n}@example.com`, accountId: null, expiresAt: now + 1e12, requestHash: 'r' }, now);
    const a = (await auth.redeem(`grant-${n}`, { hash: `session-${n}`, csrfHash: 'csrf', now, idleMs: 1e12, absoluteMs: 1e12, requestHash: 'r' }))!;
    return { accountId: a.accountId, sessionHash: `session-${n}`, now: () => now };
  };
  const device = (): Promise<string> => store.createDevice(`device-${++serial}`);
  const link = async (proof: AccountProof, dev: string, ids: string[] = ['p1']): Promise<void> => {
    const read = await store.accounts.read(proof, dev);
    const local = ids.map(id => ({ key: `profile:${id}` as const, body: profileBody(id), updatedAt: now }));
    await store.accounts.select(proof, dev, { local, accountRevision: read.account?.revision ?? 0, deviceRevision: read.device.revision, choice: 'local' }, saveLimits);
    devices.set(proof.accountId, dev);
  };
  /** Issues and commits one bot ticket of `profileId`, settled (and booked) at `now`; the verdict. */
  const play = async (proof: AccountProof, profileId = 'p1', id = `t${++tickets}`) => {
    const dev = devices.get(proof.accountId)!;
    await store.matches.issue(proof, dev, { ...ticket(id, 'bot', profileId), issuedAt: now - 1000, expiresAt: now + 1e7 }, limits);
    return store.matches.commit(proof, dev, id, input(1, ok(id), { now }));
  };
  const referralRows = async (accountId: string) => (await store.ledger.entries(accountId)).filter(e => e.source === 'referral');
  const deviceCode = async (dev: string) => (await pool.query<{ referral_code: string | null; referral_at: string | null }>('SELECT referral_code, referral_at FROM devices WHERE id=$1', [dev])).rows[0];
  const deleteAccount = (accountId: string) => store.deletions.reconcile({ read: async () => [{ accountId, deviceHashes: [] }], append: async () => {} });
  const invited = async () => {
    const inviter = await account();
    await link(inviter, await device(), ['a1']);
    const code = await store.referrals.code(inviter.accountId), guest = await device();
    expect(await store.referrals.setPending(guest, code, now)).toBe('stored');
    return { inviter, code, guest };
  };
  const bound = async () => {
    const base = await invited(), invitee = await account();
    await link(invitee, base.guest);
    now += 1000;
    return { ...base, invitee };
  };
  return { store, account, device, link, play, deviceOf: (proof: AccountProof) => devices.get(proof.accountId)!, referralRows, deviceCode, deleteAccount, invited, bound, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe('1703 referral codes and pending codes on PostgreSQL', () => {
  it('mints one stable 8-character code per account from the unambiguous alphabet', async () => {
    const r = await rig(), a = await r.account(), b = await r.account();
    const code = await r.store.referrals.code(a.accountId);
    expect(code).toMatch(new RegExp(`^[${REFERRAL_CODE_ALPHABET}]{8}$`));
    expect(await r.store.referrals.code(a.accountId)).toBe(code);
    expect(await r.store.referrals.code(b.accountId)).not.toBe(code);
    expect(await r.store.referrals.invitation(code, null, 0)).not.toBeNull();
    expect(await r.store.referrals.invitation('ZZZZZZZZ', null, 0)).toBeNull();
  });

  it('keeps the first code for the TTL, then takes a later one; refuses unknown codes, linked and unknown devices', async () => {
    const r = await rig(), one = await r.account(), two = await r.account();
    const c1 = await r.store.referrals.code(one.accountId), c2 = await r.store.referrals.code(two.accountId), guest = await r.device();
    expect(await r.store.referrals.setPending(guest, 'ZZZZZZZZ', r.now())).toBe('unknown-code');
    expect(await r.store.referrals.setPending(guest, c1, r.now())).toBe('stored');
    expect(await r.store.referrals.setPending(guest, c2, r.now() + 29 * DAY)).toBe('kept');
    expect(await r.deviceCode(guest)).toEqual({ referral_code: c1, referral_at: String(r.now()) });
    expect(await r.store.referrals.setPending(guest, c2, r.now() + 31 * DAY)).toBe('stored');
    expect(await r.deviceCode(guest)).toEqual({ referral_code: c2, referral_at: String(r.now() + 31 * DAY) });
    const linked = await r.device();
    await r.link(one, linked);
    expect(await r.store.referrals.setPending(linked, c2, r.now())).toBe('not-a-guest');
    expect(await r.store.referrals.setPending('00000000-0000-4000-8000-000000000000', c2, r.now())).toBe('unknown-device');
  });
});

describe('1806 the invitation of a code on PostgreSQL', () => {
  it('names the inviter by its board entry, null without one, with the configured gold; null for unknown or retired codes', async () => {
    const r = await rig(), named = await r.account(), nameless = await r.account(), book = pgReferralStore(pool, async () => false, { ...DEFAULT_REFERRAL_CONFIG, gold: 350 });
    // #2500: a digits-only code is the same in either case; the generator can mint one, so the test seeds one, and the wrong-case check reads a seeded code with letters.
    const lettered = await r.account();
    for (const [c, a] of [['23456789', named], ['ABCD2345', lettered]] as const) await pool.query('INSERT INTO referral_codes(code, account_id) VALUES($1,$2)', [c, a.accountId]);
    const code = await r.store.referrals.code(named.accountId), other = await r.store.referrals.code(nameless.accountId);
    expect(await book.invitation(code, null, r.now())).toEqual({ name: null, gold: 350 });
    await r.store.boardEntries.publish(named, await r.device(), { profileId: 'p1', name: 'Ines', country: 'DE', chosen: true });
    expect(await book.invitation(code, null, r.now())).toEqual({ name: 'Ines', gold: 350 });
    expect(await r.store.referrals.invitation(code, null, r.now())).toEqual({ name: 'Ines', gold: DEFAULT_REFERRAL_CONFIG.gold });
    expect(await book.invitation(other, null, r.now())).toEqual({ name: null, gold: 350 });
    expect(await book.invitation('ABCD2345', null, r.now())).toEqual({ name: null, gold: 350 });
    for (const c of ['ZZZZZZZZ', 'abc', 'abcd2345', '']) expect(await book.invitation(c, null, r.now()), c).toBeNull();
    await r.deleteAccount(named.accountId);
    expect(await book.invitation(code, null, r.now())).toBeNull();
  });
  it('answers not-a-guest for a linked device and kept for a device with an unexpired code; asks an unknown or fresh device', async () => {
    const r = await rig(), { inviter, code, guest } = await r.invited(), ask = { name: null, gold: GOLD };
    const linked = r.deviceOf(inviter);
    expect(await r.store.referrals.invitation(code, linked, r.now())).toBe('not-a-guest');
    expect(await r.store.referrals.invitation(code, guest, r.now())).toBe('kept');
    expect(await r.store.referrals.invitation(code, await r.device(), r.now())).toEqual(ask);
    expect(await r.store.referrals.invitation(code, '00000000-0000-0000-0000-000000000000', r.now())).toEqual(ask);
    expect(await r.store.referrals.invitation(code, null, r.now())).toEqual(ask);
    r.advance(30 * DAY - 1);
    expect(await r.store.referrals.invitation(code, guest, r.now())).toBe('kept');
    r.advance(1);
    expect(await r.store.referrals.invitation(code, guest, r.now())).toEqual(ask);
    expect(await r.store.referrals.invitation('ZZZZZZZZ', linked, r.now())).toBeNull();
  });
  it('names no inviter whose entry is hidden or whose deletion is pending (the leaderboard rule); the code still asks', async () => {
    const r = await rig(), hidden = await r.account(), deleting = await r.account(), book = pgReferralStore(pool, async () => false, { ...DEFAULT_REFERRAL_CONFIG, gold: 350 });
    const hd = await r.device(), dd = await r.device();
    await r.store.boardEntries.publish(hidden, hd, { profileId: 'p1', name: 'Hana', country: 'DE', chosen: true });
    await r.store.boardEntries.publish(deleting, dd, { profileId: 'p1', name: 'Dora', country: 'DE', chosen: true });
    const hiddenCode = await r.store.referrals.code(hidden.accountId), deletingCode = await r.store.referrals.code(deleting.accountId);
    expect(await book.invitation(hiddenCode, null, r.now())).toEqual({ name: 'Hana', gold: 350 });
    expect(await book.invitation(deletingCode, null, r.now())).toEqual({ name: 'Dora', gold: 350 });
    await r.store.boardEntries.setVisibility(hidden, hd, 'private');
    expect(await book.invitation(hiddenCode, null, r.now())).toEqual({ name: null, gold: 350 });
    await pool.query('INSERT INTO pending_account_deletions(account_id,device_hashes) VALUES($1,$2)', [deleting.accountId, []]);
    expect(await book.invitation(deletingCode, null, r.now())).toEqual({ name: null, gold: 350 });
  });
});

describe('1703 binding in the linking transaction on PostgreSQL', () => {
  it.each([false, true])('binds a new account and clears the device code (imported receipt: %s)', async imported => {
    const r = await rig(), { inviter, guest } = await r.invited(), invitee = await r.account();
    if (imported) await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','first-win','first-win',0,0,3,1)", [invitee.accountId]);
    await r.link(invitee, guest);
    expect(await r.store.referrals.list(inviter.accountId)).toEqual([{ name: null, invitedAt: r.now(), games: 0, needed: GAMES, paid: false, seen: false }]);
    expect(await r.deviceCode(guest)).toEqual({ referral_code: null, referral_at: null });
  });

  it('binds nothing for the own code, an expired code or an account that linked a device before, and clears the code each time', async () => {
    const r = await rig();
    const self = await r.account(), selfGuest = await r.device();
    await r.store.referrals.setPending(selfGuest, await r.store.referrals.code(self.accountId), r.now());
    await r.link(self, selfGuest);
    expect(await r.store.referrals.list(self.accountId)).toEqual([]);
    expect(await r.deviceCode(selfGuest)).toEqual({ referral_code: null, referral_at: null });

    const late = await r.invited(), lateInvitee = await r.account();
    r.advance(DEFAULT_REFERRAL_CONFIG.ttlDays * DAY + 1);
    await r.link(lateInvitee, late.guest);
    expect(await r.store.referrals.list(late.inviter.accountId)).toEqual([]);
    expect(await r.deviceCode(late.guest)).toEqual({ referral_code: null, referral_at: null });

    const old = await r.invited(), oldInvitee = await r.account();
    await r.link(oldInvitee, await r.device());
    await r.link(oldInvitee, old.guest);
    expect(await r.store.referrals.list(old.inviter.accountId)).toEqual([]);
    expect(await r.deviceCode(old.guest)).toEqual({ referral_code: null, referral_at: null });
  });
});

describe('1703 payout after the invitee settlement on PostgreSQL', () => {
  it('pays nothing after 2 matches and books 200 gold to both sides at the 3rd, with receipt, request id and balance', async () => {
    const r = await rig(), { inviter, invitee } = await r.bound();
    for (let i = 1; i < GAMES; i++) await r.play(invitee);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: GAMES - 1, paid: false });
    await r.play(invitee);
    const [mine] = await r.referralRows(inviter.accountId), [theirs] = await r.referralRows(invitee.accountId);
    expect(mine).toMatchObject({ source: 'referral', gold: GOLD, xp: 0, profileId: 'a1' });
    expect(theirs).toMatchObject({ source: 'referral', gold: GOLD, xp: 0, profileId: 'p1' });
    const id = /^referral:(.+)$/.exec(mine!.ticketId!)![1]!;
    expect(mine!.requestId).toBe(`referral/${id}`);
    expect(theirs).toMatchObject({ ticketId: `referral:${id}`, requestId: `referral/${id}` });
    expect(await r.store.ledger.balance(inviter.accountId, 'a1')).toMatchObject({ gold: GOLD, goldEarned: GOLD });
    const paid = (await r.store.ledger.entries(invitee.accountId)).reduce((n, e) => n + e.gold, 0);
    expect((await r.store.ledger.balance(invitee.accountId, 'p1'))!.gold).toBe(paid);
    expect((await r.store.ledger.profileEconomy(inviter.accountId, 'a1')).gold).toBe(GOLD);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: GAMES, paid: true, seen: false });
    await r.store.referrals.markSeen(inviter.accountId, r.now());
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ seen: true });
  });

  it.each([false, true])('keeps shadow rewards unpaid and pays once at the next match after the switch (open epoch: %s)', async openEpoch => {
    const economy = { economyLive: false };
    const r = await rig(pool, economy, openEpoch), { inviter, invitee } = await r.bound();
    for (let i = 0; i < GAMES; i++) await r.play(invitee);
    expect(await r.store.referrals.payoutIfDue(invitee.accountId, r.now())).toBe(false);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect((await pool.query('SELECT paid_at FROM referrals WHERE invitee_account_id=$1', [invitee.accountId])).rows).toEqual([{ paid_at: null }]);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ games: GAMES, paid: false, seen: false }]);
    economy.economyLive = true;
    if (!openEpoch) await r.store.cutover.open(r.now());
    r.advance(2000);
    await r.play(invitee);
    await r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toMatchObject([{ gold: GOLD }]);
    expect(await r.referralRows(invitee.accountId)).toMatchObject([{ gold: GOLD }]);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ paid: true }]);
  });

  it('waits for an open epoch even when the economy switch is on', async () => {
    const r = await rig(pool, { economyLive: true }, false), { inviter, invitee } = await r.bound();
    for (let i = 0; i < GAMES; i++) await r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect((await pool.query('SELECT paid_at FROM referrals WHERE invitee_account_id=$1', [invitee.accountId])).rows).toEqual([{ paid_at: null }]);
  });

  it('pays once: a repeat commit, a later match and a direct call book nothing more', async () => {
    const r = await rig(), { inviter, invitee } = await r.bound();
    for (let i = 0; i < GAMES; i++) await r.play(invitee, 'p1', `g${i}`);
    await r.store.matches.commit(invitee, r.deviceOf(invitee), `g${GAMES - 1}`, input(1, ok(`g${GAMES - 1}`), { now: r.now() }));
    await r.play(invitee);
    expect(await r.store.referrals.payoutIfDue(invitee.accountId, r.now())).toBe(false);
    expect(await r.referralRows(inviter.accountId)).toHaveLength(1);
    expect(await r.referralRows(invitee.accountId)).toHaveLength(1);
  });

  it('counts distinct tickets, not rows, and none booked before the binding', async () => {
    const r = await rig(), { inviter, invitee } = await r.bound();
    const raw = (t: string, profile: string, at: number) => pool.query(
      "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,'match',5,10,1,$4)", [invitee.accountId, profile, t, at]);
    for (let i = 1; i < GAMES; i++) { await raw(`two-${i}`, 'p1', r.now()); await raw(`two-${i}`, 'p2', r.now()); }
    await raw('early', 'p1', r.now() - 5000);
    expect(await r.store.referrals.payoutIfDue(invitee.accountId, r.now())).toBe(false);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: GAMES - 1, paid: false });
    await r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toHaveLength(1);
  });

  it('waits for an inviter without a profile and pays at the next invitee match', async () => {
    const r = await rig(), inviter = await r.account(), guest = await r.device(), invitee = await r.account();
    await r.store.referrals.setPending(guest, await r.store.referrals.code(inviter.accountId), r.now());
    await r.link(invitee, guest);
    r.advance(1000);
    for (let i = 0; i < GAMES; i++) await r.play(invitee);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ games: GAMES, paid: false });
    await r.link(inviter, await r.device(), ['a9']);
    await r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toMatchObject([{ profileId: 'a9', gold: GOLD }]);
    expect(await r.referralRows(invitee.accountId)).toHaveLength(1);
  });

  it.each([true, false])('prefers the latest paid profile, then the account profile, then the board (paid row: %s)', async hasPaid => {
    const r = await rig(), { inviter, invitee } = await r.bound();
    await pool.query("INSERT INTO board_entries(account_id,profile_id,name,country,chosen,hidden,updated_at) VALUES($1,'bp','Bea','DE',true,false,1)", [inviter.accountId]);
    if (hasPaid) await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'old','x1','match',5,10,1,1),($1,'lp','x2','match',5,10,1,2),($1,'gone','x3','held',5,10,1,3)", [inviter.accountId]);
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'imported','first-win','first-win',0,0,3,4)", [inviter.accountId]);
    for (let i = 0; i < GAMES; i++) await r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toMatchObject([{ profileId: hasPaid ? 'lp' : 'a1', gold: GOLD }]);
  });

  it('pays an inviter without a saved collection on its latest paid profile, else its board-entry profile', async () => {
    const r = await rig(), ledgerInviter = await r.account(), boardInviter = await r.account();
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'old','x1','match',5,10,1,1),($1,'lp','x2','match',5,10,1,2),($1,'gone','x3','held',5,10,1,3)", [ledgerInviter.accountId]);
    await pool.query("INSERT INTO board_entries(account_id,profile_id,name,country,chosen,hidden,updated_at) VALUES($1,'bp','Bea','DE',true,false,1)", [boardInviter.accountId]);
    for (const inviter of [ledgerInviter, boardInviter]) {
      const guest = await r.device(), invitee = await r.account();
      await r.store.referrals.setPending(guest, await r.store.referrals.code(inviter.accountId), r.now());
      await r.link(invitee, guest);
      r.advance(1000);
      for (let i = 0; i < GAMES; i++) await r.play(invitee);
    }
    expect(await r.referralRows(ledgerInviter.accountId)).toMatchObject([{ profileId: 'lp', gold: GOLD }]);
    expect(await r.referralRows(boardInviter.accountId)).toMatchObject([{ profileId: 'bp', gold: GOLD }]);
  });

  // The inviter holds no seat of the ticket, so the payout is not part of the settlement (lock order, pg-match-store): a held
  // inviter balance row times the payout out, never the settlement; the next invitee booking pays.
  it('settles the 3rd match while the inviter balance row is held; the payout follows at the next booking', async () => {
    const r = await rig(quick), { inviter, invitee } = await r.bound();
    for (let i = 1; i < GAMES; i++) await r.play(invitee);
    await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,1) ON CONFLICT DO NOTHING', [inviter.accountId, 'a1']);
    const c = await pool.connect();
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [inviter.accountId, 'a1']);
    try {
      expect(await r.play(invitee, 'p1', 'third')).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
    } finally { await c.query('ROLLBACK'); c.release(); }
    expect((await r.store.ledger.entries(invitee.accountId)).filter(e => e.ticketId === 'third' && e.source === 'match')).toHaveLength(1);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
    await r.play(invitee);
    expect(await r.referralRows(inviter.accountId)).toHaveLength(1);
    expect(await r.referralRows(invitee.accountId)).toHaveLength(1);
  });
});

describe('1703 deletion of either side on PostgreSQL', () => {
  it('an invitee deleted before the payout keeps the row without a name and never pays; a replay of the journal changes nothing', async () => {
    const r = await rig(), { inviter, invitee, guest } = await r.bound();
    await r.store.boardEntries.publish(invitee, guest, { profileId: 'p1', name: 'Kim', country: 'DE', chosen: true });
    expect((await r.store.referrals.list(inviter.accountId))[0]).toMatchObject({ name: 'Kim' });
    for (let i = 1; i < GAMES; i++) await r.play(invitee);
    await r.deleteAccount(invitee.accountId);
    await r.deleteAccount(invitee.accountId);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: null, games: 0, paid: false }]);
    expect(await r.store.referrals.payoutIfDue(invitee.accountId, r.now())).toBe(false);
    expect(await r.referralRows(inviter.accountId)).toEqual([]);
  });

  it('an inviter keeps the gold after the invitee is deleted', async () => {
    const r = await rig(), { inviter, invitee } = await r.bound();
    for (let i = 0; i < GAMES; i++) await r.play(invitee);
    await r.deleteAccount(invitee.accountId);
    expect(await r.referralRows(inviter.accountId)).toHaveLength(1);
    expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: null, paid: true }]);
  });

  it('an inviter deleted before the payout takes its rows along and retires its code; the invitee is never paid', async () => {
    const r = await rig(), { inviter, invitee, code } = await r.bound();
    await r.deleteAccount(inviter.accountId);
    await r.deleteAccount(inviter.accountId);
    for (let i = 0; i < GAMES; i++) await r.play(invitee);
    expect(await r.referralRows(invitee.accountId)).toEqual([]);
    expect(await r.store.referrals.list(inviter.accountId)).toEqual([]);
    expect(await r.store.referrals.invitation(code, null, 0)).toBeNull();
    expect((await pool.query('SELECT account_id FROM referral_codes WHERE code=$1', [code])).rows).toEqual([{ account_id: null }]);
    expect((await pool.query('SELECT count(*)::int AS n FROM referrals')).rows[0]).toEqual({ n: 0 });
  });
});

referralPayoutContract('PostgreSQL', async () => {
  await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,match_tickets,referral_codes,referrals,economy_epochs,economy_openings CASCADE');
  return { store: pgStore(pool, {}, { economyLive: true }), auth: pgAuthStore(pool), setClock: () => {} };
});
