import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { initializeDeletionJournal, readDeletionJournal } from '../src/deletion-journal';
import { fileDeletionJournal } from '../src/deletion-store';
import { prepareCloud } from '../src/cloud-startup';
import { pgPublicProfileStore } from '../src/pg-public-profile';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
import { collection } from './account-saves-contract';
import { accountColumns, accountRows, leftoverRows, seedEconomyRows, unseededTables } from './deletion-coverage';

// #1512 (plan #1347 T3): every table with an account column either cascades from accounts or is deleted by a line in
// purge(), or unlinks retained number rows. The guard seeds a row of the account in every such table, deletes the account through the production path
// and counts what is left. A throwaway schema, not a throwaway database (#1493); the journal is a test file of its own.
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
let admin: pg.Pool; let db: pg.Pool; let schema: string; const dirs: string[] = [];
beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  admin = createPool(process.env.DATABASE_URL);
  schema = 'wobble_deletion_cov_' + randomBytes(6).toString('hex') + (process.env.ROTA_DB_SUFFIX ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set('options', `-c search_path=${schema}`);
  db = createPool(url.toString()); await migrate(db);
});
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
  await db.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries CASCADE');
});
afterAll(async () => { await db?.end(); await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin?.end(); });

async function seededAccount() {
  const dir = await mkdtemp(join(tmpdir(), 'wobble-deletion-cov-')); dirs.push(dir);
  const path = join(dir, 'journal'); await initializeDeletionJournal(path);
  const store = pgStore(db); const auth = pgAuthStore(db); const now = 1000;
  // retryMs keeps the redeemed link for a retried request: account_redeemed_grants gets a row of the account.
  const redeem = async (name: string, email: string) => {
    await auth.issue({ hash: hash(name + '-link'), email, accountId: null, expiresAt: 1000000, requestHash: 'r' }, now);
    return (await auth.redeem(hash(name + '-link'), { hash: hash(name + '-session'), csrfHash: hash('c'), now, idleMs: 100000, absoluteMs: 200000, requestHash: 'r', retryMs: 60000 }))!;
  };
  const account = await redeem('account', 'p@example.com'); const bystander = await redeem('bystander', 'q@example.com');
  await db.query('INSERT INTO account_numbers(number,account_id) VALUES(4821,$1)', [account.accountId]);
  const proof: AccountProof = { accountId: account.accountId, sessionHash: hash('account-session'), now: () => now };
  const device = await store.createDevice(hash('device-one')); await store.upsert(device, collection(1));
  await store.accounts.select(proof, device, { local: collection(2), accountRevision: 0, deviceRevision: 1, choice: 'local' }, limits);
  await store.replays.putAccount(proof, device, 'replay', { names: ['A', 'B'] });
  await auth.issue({ hash: hash('bound-unused'), email: 'p@example.com', accountId: account.accountId, expiresAt: 1000000, requestHash: 'r' }, now);
  // Two deletion grants: the one used is consumed before the purge, the spare goes with the account.
  await auth.issueDeletion(hash('delete-spare'), proof, 1000000); await auth.issueDeletion(hash('delete-token'), proof, 1000000);
  await seedEconomyRows(db, account.accountId, bystander.accountId);
  return { store, path, proof, id: account.accountId, bystander: bystander.accountId };
}

async function deleteAccount(f: Awaited<ReturnType<typeof seededAccount>>): Promise<string[]> {
  // The pending row exists only between the fenced commit and the purge: check the seed there.
  let unseeded: string[] = ['beforePurge never ran'];
  await f.store.deletions.delete(f.proof, hash('delete-token'), fileDeletionJournal(f.path), { beforePurge: async () => { unseeded = await unseededTables(db, f.id); } });
  return unseeded;
}

describe('#1512 deletion coverage guard', () => {
  it('finds account columns: cascade, the pending row purge() deletes, and retained numbers the FK unlinks', async () => {
    const columns = await accountColumns(db);
    expect(columns.length).toBeGreaterThan(20);
    expect(columns.filter(c => !c.cascade).map(c => `${c.table}.${c.column}`)).toEqual(['account_numbers.account_id', 'accounts.id', 'pending_account_deletions.account_id', 'playtest_set_log.account_id', 'referral_codes.account_id', 'referrals.invitee_account_id']);
  });

  it('leaves no row of a deleted account in any table with an account column, and keeps the bystander rows', async () => {
    const f = await seededAccount();
    const bystanderBefore = await accountRows(db, f.bystander);
    expect(await deleteAccount(f)).toEqual([]);
    expect(await leftoverRows(db, f.id)).toEqual([]);
    expect((await db.query('SELECT * FROM account_numbers WHERE number=4821')).rows).toEqual([{ number: 4821, account_id: null }]);
    // The sole-account result goes; the shared result belongs to the surviving seat too.
    expect((await db.query("SELECT count(*)::int AS n FROM match_results WHERE ticket_id='cov-own'")).rows[0].n).toBe(0);
    expect((await db.query("SELECT count(*)::int AS n FROM match_results WHERE ticket_id='cov-seat'")).rows[0].n).toBe(1);
    expect((await db.query("SELECT count(*)::int AS n FROM match_results WHERE ticket_id='cov-bystander'")).rows[0].n).toBe(1);
    // A shared row written before joined_at existed stays occupied after anonymisation too.
    expect((await db.query("SELECT joined_at FROM match_tickets WHERE id='cov-seat'")).rows[0].joined_at).toBe('1');
    // The bystander keeps the shared ticket; it loses only the pair count they shared, the referral the account made of it
    // (#1703; its own referral of the account stays, without the account), the friendship and both requests between them (#2326).
    const lost: Record<string, number> = { pair_endings: 1, referrals: 1, friendships: 1, friend_requests: 2 };
    const expected = new Map([...bystanderBefore].map(([table, n]) => [table, n - (lost[table] ?? 0)]));
    expect(await accountRows(db, f.bystander)).toEqual(expected);
    expect(await readDeletionJournal(f.path)).toEqual([{ accountId: f.id, deviceHashes: [hash('device-one')] }]);
  });

  it('2365 removes the public profile with the account: its public id and its published look, and the address reads not found', async () => {
    const f = await seededAccount();
    const before = (await db.query<{ public_id: string; look: unknown }>('SELECT public_id, look FROM board_entries WHERE account_id=$1', [f.id])).rows;
    expect(before).toHaveLength(1);
    const [{ public_id: publicId, look }] = before as [{ public_id: string; look: unknown }];
    expect(look).toEqual({ skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' });
    const profiles = pgPublicProfileStore(db);
    expect(await profiles.read(publicId)).toMatchObject({ accountId: f.id, name: 'Ada' });
    expect(await deleteAccount(f)).toEqual([]);
    expect(await profiles.read(publicId)).toBeNull();
    expect((await db.query('SELECT count(*)::int AS n FROM board_entries WHERE public_id=$1 OR account_id=$2', [publicId, f.id])).rows[0].n).toBe(0);
  });

  it('journal replay retains the bare number and unlinks its account, also when replayed again', async () => {
    const f = await seededAccount();
    await expect(f.store.deletions.delete(f.proof, hash('delete-token'), fileDeletionJournal(f.path), {
      beforePurge: async () => { throw new Error('crash after journal fsync'); },
    })).rejects.toThrow('deletion requires reconciliation');
    expect((await db.query('SELECT * FROM account_numbers WHERE number=4821')).rows).toEqual([{ number: 4821, account_id: f.id }]);
    expect(await prepareCloud(pgStore(db), f.path)).toBe(true);
    expect(await leftoverRows(db, f.id)).toEqual([]);
    expect((await db.query('SELECT * FROM account_numbers WHERE number=4821')).rows).toEqual([{ number: 4821, account_id: null }]);
    expect(await prepareCloud(pgStore(db), f.path)).toBe(true);
    expect((await db.query('SELECT * FROM account_numbers WHERE number=4821')).rows).toEqual([{ number: 4821, account_id: null }]);
    const intent = { accountId: f.id, deviceHashes: [hash('device-one')] };
    expect(await readDeletionJournal(f.path)).toEqual([intent]);
  });

  it('is red on a probe table with an account column but neither a cascade nor a line in purge()', async () => {
    await db.query('CREATE TABLE cutover_probe(account_id uuid)');
    try {
      const f = await seededAccount();
      expect(await accountColumns(db)).toContainEqual({ table: 'cutover_probe', column: 'account_id', cascade: false });
      // Unseeded, the guard cannot see the table: it says so instead of passing silently.
      expect(await unseededTables(db, f.id)).toContain('table cutover_probe holds no row of the account before deletion');
      await db.query('INSERT INTO cutover_probe VALUES($1)', [f.id]);
      expect(await deleteAccount(f)).toEqual([]);
      expect(await leftoverRows(db, f.id)).toEqual(['table cutover_probe keeps 1 row of deleted account']);
    } finally { await db.query('DROP TABLE cutover_probe'); }
  });
});
