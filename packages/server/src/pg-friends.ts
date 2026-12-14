import type pg from 'pg';
import { FRIEND_REQUESTS_IN_LIST_MAX, type FriendPlayer, type FriendRequestRow } from '@wobble/shared';
import { levelFor } from '@wobble/shared/match';
import { withTransaction } from './pg-transaction';
import { liveAccount } from './pg-read-fence';
import { storedLook } from './pg-board-entry-store';
import { byName, canRequest, friendsLimit, sendRule, type FriendsStore } from './friends';

interface PlayerRow { public_id: string; name: string; country: string; look: unknown; xp: string | null; at?: string }
const player = (r: PlayerRow): FriendPlayer => ({ publicId: r.public_id, name: r.name, country: r.country, level: levelFor(r.xp === null ? 0 : Number(r.xp)), look: storedLook(r.look) });
const requestRow = (r: PlayerRow): FriendRequestRow => ({ player: player(r), at: Number(r.at) });

/** The published, live board entry of `other` with the XP of its profile: one list row. */
const PLAYER = `JOIN board_entries e ON e.account_id = x.other AND e.name IS NOT NULL AND ${liveAccount('e.account_id')}
LEFT JOIN ledger_balances b ON b.account_id = e.account_id AND b.profile_id = e.profile_id`;
const FRIENDS = `SELECT e.public_id, e.name, e.country, e.look, b.xp
FROM (SELECT CASE WHEN account_lo = $1 THEN account_hi ELSE account_lo END AS other FROM friendships WHERE account_lo = $1 OR account_hi = $1) x
${PLAYER}`;
const INCOMING = `SELECT e.public_id, e.name, e.country, e.look, b.xp, x.created_at AS at
FROM (SELECT sender_account_id AS other, created_at FROM friend_requests WHERE receiver_account_id = $1 AND state = 'open') x
${PLAYER} ORDER BY x.created_at DESC, e.public_id COLLATE "C" LIMIT ${FRIEND_REQUESTS_IN_LIST_MAX}`;
const OUTGOING = `SELECT e.public_id, e.name, e.country, e.look, b.xp, x.created_at AS at
FROM (SELECT receiver_account_id AS other, created_at FROM friend_requests WHERE sender_account_id = $1 AND state = 'open') x
${PLAYER} ORDER BY x.created_at DESC, e.public_id COLLATE "C"`;

/** Everything a send decides on, for sender $1 and target $2 (`SendFacts`). */
const SEND_FACTS = `SELECT
 EXISTS (SELECT 1 FROM board_entries WHERE account_id = $2 AND name IS NOT NULL AND allow_requests) AND ${liveAccount('$2::uuid')} AS reachable,
 EXISTS (SELECT 1 FROM board_entries WHERE account_id = $1 AND name IS NOT NULL) AND ${liveAccount('$1::uuid')} AS sender_published,
 EXISTS (SELECT 1 FROM friendships WHERE account_lo = LEAST($1::uuid, $2::uuid) AND account_hi = GREATEST($1::uuid, $2::uuid)) AS friends,
 EXISTS (SELECT 1 FROM friend_requests WHERE sender_account_id = $1 AND receiver_account_id = $2 AND state = 'open') AS own_open,
 EXISTS (SELECT 1 FROM friend_requests WHERE sender_account_id = $2 AND receiver_account_id = $1 AND state = 'open') AS their_open,
 (SELECT answered_at FROM friend_requests WHERE sender_account_id = $1 AND receiver_account_id = $2 AND state = 'declined') AS declined_at,
 (SELECT count(*) FROM friend_requests WHERE sender_account_id = $1 AND state = 'open')::int AS outgoing,
 (SELECT count(*) FROM friendships WHERE account_lo = $1 OR account_hi = $1)::int AS sender_friends,
 (SELECT count(*) FROM friendships WHERE account_lo = $2 OR account_hi = $2)::int AS target_friends`;
interface FactsRow { reachable: boolean; sender_published: boolean; friends: boolean; own_open: boolean; their_open: boolean; declined_at: string | null; outgoing: number; sender_friends: number; target_friends: number }

const FRIEND_COUNTS = `SELECT
 EXISTS (SELECT 1 FROM friend_requests WHERE sender_account_id = $2 AND receiver_account_id = $1 AND state = 'open') AS open,
 (SELECT count(*) FROM friendships WHERE account_lo = $1 OR account_hi = $1)::int AS actor_friends,
 (SELECT count(*) FROM friendships WHERE account_lo = $2 OR account_hi = $2)::int AS other_friends`;

const RELATION = `SELECT
 EXISTS (SELECT 1 FROM friendships WHERE account_lo = LEAST($1::uuid, $2::uuid) AND account_hi = GREATEST($1::uuid, $2::uuid)) AS friend,
 EXISTS (SELECT 1 FROM friend_requests WHERE sender_account_id = $1 AND receiver_account_id = $2 AND state = 'open') AS outgoing,
 EXISTS (SELECT 1 FROM friend_requests WHERE sender_account_id = $2 AND receiver_account_id = $1 AND state = 'open') AS incoming,
 (SELECT answered_at FROM friend_requests WHERE sender_account_id = $1 AND receiver_account_id = $2 AND state = 'declined') AS declined_at,
 COALESCE((SELECT allow_requests FROM board_entries WHERE account_id = $2), true) AS allows,
 EXISTS (SELECT 1 FROM board_entries WHERE account_id = $1 AND name IS NOT NULL) AND ${liveAccount('$1::uuid')} AS viewer_published`;

/**
 * Friends (#2326) on PostgreSQL (migration 052). Each command is one transaction that first takes a transaction-level advisory
 * lock on both accounts of the pair, lower id first: every write that touches an account's friendships or requests holds that
 * account's lock, so two accepts, two sends that meet, or a send beside an accept cannot both pass a limit or insert the pair
 * twice. The advisory keys are their own (pg-locks: "advisory locks guard their own keys") and no row lock is taken before them.
 */
export function pgFriendsStore(pool: pg.Pool): FriendsStore {
  const lockPair = async (client: pg.PoolClient, a: string, b: string) => {
    for (const id of [a, b].sort()) await client.query("SELECT pg_advisory_xact_lock(hashtext('friends'), hashtext($1))", [id]);
  };
  /** The account behind a public id, published or not; null for an unknown id. */
  const accountOf = async (client: pg.ClientBase, publicId: string): Promise<string | null> =>
    (await client.query<{ account_id: string }>('SELECT account_id FROM board_entries WHERE public_id = $1', [publicId])).rows[0]?.account_id ?? null;
  const befriend = async (client: pg.PoolClient, a: string, b: string, now: number) => {
    await client.query('INSERT INTO friendships(account_lo, account_hi, created_at) VALUES(LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid), $3)', [a, b, now]);
    await client.query('DELETE FROM friend_requests WHERE (sender_account_id = $1 AND receiver_account_id = $2) OR (sender_account_id = $2 AND receiver_account_id = $1)', [a, b]);
  };
  /** Runs `run` on the pair (actor, the account of `publicId`) under its lock; `no-request` for an unknown id. */
  const onPair = <T>(actor: string, publicId: string, run: (client: pg.PoolClient, other: string) => Promise<T>) => withTransaction(pool, async client => {
    const other = await accountOf(client, publicId);
    if (other === null || other === actor) return 'no-request' as const;
    await lockPair(client, actor, other);
    return run(client, other);
  });
  return {
    async list(accountId) {
      const [friends, incoming, outgoing, allow] = await Promise.all([
        pool.query<PlayerRow>(FRIENDS, [accountId]), pool.query<PlayerRow>(INCOMING, [accountId]), pool.query<PlayerRow>(OUTGOING, [accountId]),
        pool.query<{ allow_requests: boolean }>('SELECT allow_requests FROM board_entries WHERE account_id = $1', [accountId]),
      ]);
      return { friends: friends.rows.map(player).sort(byName), incoming: incoming.rows.map(requestRow), outgoing: outgoing.rows.map(requestRow), allowRequests: allow.rows[0]?.allow_requests ?? true };
    },
    send(actor, publicId, now) {
      return withTransaction(pool, async client => {
        const target = await accountOf(client, publicId);
        if (target === null || target === actor) return target === actor ? 'self' : 'not-found';
        await lockPair(client, actor, target);
        const r = (await client.query<FactsRow>(SEND_FACTS, [actor, target])).rows[0]!;
        const decided = sendRule(actor, {
          target, reachable: r.reachable, senderPublished: r.sender_published, friends: r.friends, ownOpen: r.own_open, theirOpen: r.their_open,
          declinedAt: r.declined_at === null ? null : Number(r.declined_at), outgoing: r.outgoing, senderFriends: r.sender_friends, targetFriends: r.target_friends,
        }, now);
        if (decided === 'meet') { await befriend(client, actor, target, now); return 'accepted'; }
        if (decided === 'request') {
          // A declined row past its cooldown is replaced by the new request.
          await client.query(`INSERT INTO friend_requests(sender_account_id, receiver_account_id, state, created_at) VALUES($1, $2, 'open', $3)
            ON CONFLICT (sender_account_id, receiver_account_id) DO UPDATE SET state = 'open', created_at = excluded.created_at, answered_at = NULL`, [actor, target, now]);
          return 'sent';
        }
        return decided;
      });
    },
    accept(actor, publicId, now) {
      return onPair(actor, publicId, async (client, sender) => {
        const r = (await client.query<{ open: boolean; actor_friends: number; other_friends: number }>(FRIEND_COUNTS, [actor, sender])).rows[0]!;
        if (!r.open) return 'no-request';
        const limit = friendsLimit(r.actor_friends, r.other_friends);
        if (limit) return limit;
        await befriend(client, actor, sender, now);
        return 'ok';
      });
    },
    decline(actor, publicId, now) {
      return onPair(actor, publicId, async (client, sender) => (await client.query(
        "UPDATE friend_requests SET state = 'declined', answered_at = $3 WHERE sender_account_id = $1 AND receiver_account_id = $2 AND state = 'open'", [sender, actor, now])).rowCount ? 'ok' : 'no-request');
    },
    withdraw(actor, publicId) {
      return onPair(actor, publicId, async (client, receiver) => (await client.query(
        "DELETE FROM friend_requests WHERE sender_account_id = $1 AND receiver_account_id = $2 AND state = 'open'", [actor, receiver])).rowCount ? 'ok' : 'no-request');
    },
    remove(actor, publicId) {
      return onPair(actor, publicId, async (client, friend) => (await client.query(
        'DELETE FROM friendships WHERE account_lo = LEAST($1::uuid, $2::uuid) AND account_hi = GREATEST($1::uuid, $2::uuid)', [actor, friend])).rowCount ? 'ok' : 'no-request');
    },
    async setAllowRequests(accountId, allow, now) {
      // A row may exist before the first publish, as for the visibility; the publish upsert never names this column.
      await pool.query(`INSERT INTO board_entries(account_id, allow_requests, updated_at) VALUES($1, $2, $3)
        ON CONFLICT (account_id) DO UPDATE SET allow_requests = excluded.allow_requests`, [accountId, allow, now]);
    },
    async relation(viewer, target, now) {
      if (viewer === target) return { relation: 'self', canRequest: false };
      const r = (await pool.query<{ friend: boolean; outgoing: boolean; incoming: boolean; declined_at: string | null; allows: boolean; viewer_published: boolean }>(RELATION, [viewer, target])).rows[0]!;
      const relation = r.friend ? 'friend' : r.outgoing ? 'outgoing' : r.incoming ? 'incoming' : 'none';
      return { relation, canRequest: canRequest(relation, r.allows, r.declined_at === null ? null : Number(r.declined_at), r.viewer_published, now) };
    },
  };
}
