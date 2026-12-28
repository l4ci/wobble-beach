import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { pgPublicProfileStore } from '../src/pg-public-profile';
import { pgFriendsStore } from '../src/pg-friends';
import { FRIENDS_MAX } from '@wobble/shared';
import { accountHarness } from './account-saves-contract';
import { friendsContract } from './friends-contract';
import { friendSearchContract } from './friend-search-contract';

// The friends store contract (#2326) on PostgreSQL: migration 052's tables and board entry columns.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,board_entries,friendships,friend_requests,match_tickets CASCADE');

friendsContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, {
  async xp(f, accountId, profileId, xp) {
    await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,$3,0,0,1,$4)', [accountId, profileId, xp, f.proof.now()]);
  },
  async publicIdOf(_f, accountId) {
    return (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]?.public_id ?? null;
  },
  async match(f, m) {
    const at = f.proof.now(), seat1 = m.seat1 === null ? null : '{}';
    await pool.query(`INSERT INTO match_tickets(id, account_id, opponent_account_id, declared_loadout, declared_quest_period, opponent_declared_loadout,
      opponent_declared_quest_period, mode, rules, seed, version, status, ranked, issued_at, expires_at, closed_at)
      VALUES($1, $2, $3, '{}', '{}', $4, $4, $5, $10, 1, 'v', $6, $7, $8::bigint, $8::bigint + 60000, $9)`,
    [m.id, m.seat0, m.seat1, seat1, m.mode, m.status, m.ranked ?? false, at, m.status === 'open' ? null : at, m.playtest ? '{"moves":1}' : '{}']);
    if (m.status !== 'settled') return;
    await pool.query(`INSERT INTO match_results(ticket_id, mode, version, winner, result, ticks, checksum, digest, verified_at)
      VALUES($1, $2, 'v', $3, $4, 600, 0, '\\x00', $5)`, [m.id, m.mode, m.winner, JSON.stringify({ winner: m.winner, ...(m.ending ? { ending: m.ending } : {}) }), at]);
  },
});

friendSearchContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); },
  async (_f, accountId) => (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]?.public_id ?? null);

// Rows only PostgreSQL can hold: written by an older server or caught inside a running deletion.
describe('2326 postgres rows outside the store', () => {
  async function pair() {
    await clean();
    const f = await accountHarness(pgStore(pool), pgAuthStore(pool));
    const other = await f.other(), device = await f.store.createDevice('device-other');
    await f.store.boardEntries.publish(f.proof, f.device, { profileId: 'prof-one', name: 'One', country: 'DE', chosen: false });
    await f.store.boardEntries.publish(other, device, { profileId: 'prof-two', name: 'Two', country: 'DE', chosen: false });
    const idOf = async (accountId: string) => (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]!.public_id;
    return { f, other, device, one: await idOf(f.proof.accountId), two: await idOf(other.accountId) };
  }

  it('reads a public row an older server hid (hidden only) as private: the profile is not found and the entry says private', async () => {
    const { f, other, one } = await pair();
    expect(await pgPublicProfileStore(pool).read(one)).not.toBeNull();
    await pool.query('UPDATE board_entries SET hidden = true WHERE account_id = $1', [f.proof.accountId]);
    expect(await pgPublicProfileStore(pool).read(one)).toBeNull();
    expect(await f.store.boardEntries.read(f.proof, f.device)).toMatchObject({ visibility: 'private', hidden: true });
    const number = await pgAuthStore(pool).ensureTag(f.proof.accountId);
    const found = async (q: string) => (await f.store.friends.search(other.accountId, q)).map(r => r.player.name);
    expect({ name: await found('One'), number: await found(`#${number}`), both: await found(`One#${number}`) }).toEqual({ name: [], number: [], both: ['One'] });
  });

  it('keeps a Friends row an older server hid as friends', async () => {
    const { f, one } = await pair();
    await f.store.boardEntries.setVisibility(f.proof, f.device, 'friends');
    await pool.query('UPDATE board_entries SET hidden = true WHERE account_id = $1', [f.proof.accountId]);
    expect(await pgPublicProfileStore(pool).read(one)).toMatchObject({ visibility: 'friends' });
  });

  it('refuses a sender inside a running deletion as without an entry, like the memory store', async () => {
    const { f, two } = await pair();
    await pool.query('INSERT INTO pending_account_deletions(account_id, device_hashes) VALUES($1, $2)', [f.proof.accountId, []]);
    expect(await f.store.friends.send(f.proof.accountId, two, f.proof.now())).toBe('no-entry');
    expect((await pool.query('SELECT count(*)::int AS n FROM friend_requests')).rows[0].n).toBe(0);
  });
});

describe('2329 postgres friends list scores', () => {
  it(`reads ${FRIENDS_MAX} friends with their scores in the same four queries as an empty list`, async () => {
    await clean();
    // One reader and FRIENDS_MAX published friends; the reader won one settled online match against each, on alternating seats.
    const ids = (await pool.query<{ id: string }>(`INSERT INTO accounts(id, email) SELECT gen_random_uuid(), 'f' || n || '@example.com'
      FROM generate_series(0, $1) n RETURNING id`, [FRIENDS_MAX])).rows.map(r => r.id);
    const [me, ...friends] = ids as [string, ...string[]];
    await pool.query(`INSERT INTO board_entries(account_id, updated_at, name, country, profile_id) SELECT id, 1, 'p' || ord, 'DE', 'prof'
      FROM unnest($1::uuid[]) WITH ORDINALITY u(id, ord)`, [ids]);
    await pool.query(`INSERT INTO friendships(account_lo, account_hi, created_at) SELECT LEAST($1::uuid, f), GREATEST($1::uuid, f), 1 FROM unnest($2::uuid[]) f`, [me, friends]);
    await pool.query(`INSERT INTO match_tickets(id, account_id, opponent_account_id, declared_loadout, declared_quest_period, opponent_declared_loadout,
      opponent_declared_quest_period, mode, rules, seed, version, status, issued_at, expires_at)
      SELECT 'h' || ord, CASE WHEN ord % 2 = 0 THEN $1::uuid ELSE f END, CASE WHEN ord % 2 = 0 THEN f ELSE $1::uuid END, '{}', '{}', '{}', '{}', 'online', '{}', 1, 'v', 'settled', 1, 2
      FROM unnest($2::uuid[]) WITH ORDINALITY u(f, ord)`, [me, friends]);
    await pool.query(`INSERT INTO match_results(ticket_id, mode, version, winner, result, ticks, checksum, digest, verified_at)
      SELECT id, 'online', 'v', CASE WHEN account_id = $1 THEN 0 ELSE 1 END, '{}', 1, 0, '\\x00', 2 FROM match_tickets`, [me]);
    let queries = 0;
    const counted = { query: (...a: unknown[]) => { queries++; return (pool.query as (...b: unknown[]) => unknown)(...a); } } as unknown as pg.Pool;
    const empty = await pgFriendsStore(counted).list(randomUUID());
    expect(empty.friends).toEqual([]);
    const emptyQueries = queries;
    queries = 0;
    const list = await pgFriendsStore(counted).list(me);
    expect(list.friends).toHaveLength(FRIENDS_MAX);
    expect(list.friends.every(p => p.score?.won === 1 && p.score.lost === 0)).toBe(true);
    expect(queries).toBe(emptyQueries);
    expect(queries).toBe(4);
  });
});
