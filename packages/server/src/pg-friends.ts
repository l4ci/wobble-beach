import type pg from 'pg';
import { FRIEND_DECLINE_COOLDOWN_MS, FRIEND_REQUESTS_IN_LIST_MAX, FRIEND_SEARCH_RESULTS_MAX, type FriendPlayer, type FriendRequestRow, type FriendRow, type FriendSearchRow } from '@wobble/shared';
import { levelFor } from '@wobble/shared/match';
import { withTransaction } from './pg-transaction';
import { liveAccount } from './pg-read-fence';
import { storedLook } from './pg-board-entry-store';
import { FINDS, findableSql, foldNameSql, nameRankSql, readFriendSearch } from './friend-search';
import { byName, canRequest, friendsLimit, noScore, sendRule, type FriendsStore, type RoomHost } from './friends';

interface PlayerRow { public_id: string; name: string; country: string; look: unknown; xp: string | null; at?: string }
interface FriendDbRow extends PlayerRow { won: number; lost: number }
const player = (r: PlayerRow): FriendPlayer => ({ publicId: r.public_id, name: r.name, country: r.country, level: levelFor(r.xp === null ? 0 : Number(r.xp)), look: storedLook(r.look) });
const friendRow = (r: FriendDbRow): FriendRow => ({ ...player(r), score: { won: r.won, lost: r.lost } });
const requestRow = (r: PlayerRow): FriendRequestRow => ({ player: player(r), at: Number(r.at) });

/** The published, live board entry of `other` with the XP of its profile: one list row. */
const PLAYER = `JOIN board_entries e ON e.account_id = x.other AND e.name IS NOT NULL AND ${liveAccount('e.account_id')}
LEFT JOIN ledger_balances b ON b.account_id = e.account_id AND b.profile_id = e.profile_id`;
/**
 * The score of $1 against each account the SQL set `others` names (#2329): `countsInScore` (match-store.ts) in SQL, one grouped half
 * per seat of $1 (`match_tickets_open` leads with `account_id`, `match_tickets_opponent` with `opponent_account_id`). A pair that
 * never played has no row.
 */
const scores = (others: string) => `SELECT other, sum(won)::int AS won, sum(lost)::int AS lost FROM (
 SELECT t.opponent_account_id AS other, count(*) FILTER (WHERE r.winner = 0) AS won, count(*) FILTER (WHERE r.winner = 1) AS lost
 FROM match_tickets t JOIN match_results r ON r.ticket_id = t.id
 WHERE t.account_id = $1 AND t.opponent_account_id IN (${others}) AND t.mode = 'online' AND t.rules->'moves' IS NULL AND t.status = 'settled' GROUP BY 1
 UNION ALL
 SELECT t.account_id, count(*) FILTER (WHERE r.winner = 1), count(*) FILTER (WHERE r.winner = 0)
 FROM match_tickets t JOIN match_results r ON r.ticket_id = t.id
 WHERE t.opponent_account_id = $1 AND t.account_id IN (${others}) AND t.mode = 'online' AND t.rules->'moves' IS NULL AND t.status = 'settled' GROUP BY 1
) s GROUP BY other`;
/** The friends of $1 with the score against each: one query for the whole list (AC-6 of #2329). */
const FRIENDS = `WITH x AS (SELECT CASE WHEN account_lo = $1 THEN account_hi ELSE account_lo END AS other FROM friendships WHERE account_lo = $1 OR account_hi = $1)
SELECT e.public_id, e.name, e.country, e.look, b.xp, COALESCE(s.won, 0) AS won, COALESCE(s.lost, 0) AS lost
FROM x ${PLAYER}
LEFT JOIN (${scores('SELECT other FROM x')}) s ON s.other = x.other`;
/** The score of $1 against $2. */
const PAIR_SCORE = scores('$2::uuid');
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

/** Every friend of $1 (account ids), whatever the entries. */
const FRIEND_IDS = 'SELECT CASE WHEN account_lo = $1 THEN account_hi ELSE account_lo END AS other FROM friendships WHERE account_lo = $1 OR account_hi = $1';

/** The published, live entries of the accounts $2, each with whether it is a friend of $1. */
const HOSTS = `SELECT e.account_id, e.name, e.country, e.show_status, EXISTS (SELECT 1 FROM friendships f WHERE f.account_lo = LEAST($1::uuid, e.account_id) AND f.account_hi = GREATEST($1::uuid, e.account_id)) AS friend
FROM board_entries e WHERE e.account_id = ANY($2::uuid[]) AND e.name IS NOT NULL AND ${liveAccount('e.account_id')}`;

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

interface SearchDbRow extends PlayerRow { relation: Exclude<FriendSearchRow['relation'], 'none'> | null }
/** Whoever $1 is friends with or has an open request with, each once; the order of `relation` settles a pair with more than one row. */
const KNOWN = `known AS (SELECT DISTINCT ON (other) other, relation FROM (
 SELECT CASE WHEN account_lo = $1 THEN account_hi ELSE account_lo END AS other, 'friend' AS relation, 0 AS ord FROM friendships WHERE account_lo = $1 OR account_hi = $1
 UNION ALL SELECT receiver_account_id, 'outgoing', 1 FROM friend_requests WHERE sender_account_id = $1 AND state = 'open'
 UNION ALL SELECT sender_account_id, 'incoming', 2 FROM friend_requests WHERE receiver_account_id = $1 AND state = 'open') r ORDER BY other, ord)`;
/** The entries the search of $1 may find (#3067, `findable`) with the visibilities $2 of its form, joined to the XP of the profile. */
const FOUND = `LEFT JOIN known k ON k.other = e.account_id
LEFT JOIN ledger_balances b ON b.account_id = e.account_id AND b.profile_id = e.profile_id
WHERE e.name IS NOT NULL AND e.account_id <> $1 AND ${liveAccount('e.account_id')} AND ${findableSql('e', 'k.relation', '$2')}`;
/**
 * The search by the name $3. It reads every entry: over 10,000 of them it takes 34 ms on a busy machine, so it has no index.
 * `wanted` and `named` are materialized so each name is folded once.
 */
const SEARCH_NAME = `WITH ${KNOWN}, wanted AS MATERIALIZED (SELECT ${foldNameSql('$3::text')} AS name),
named AS MATERIALIZED (SELECT account_id, ${foldNameSql('name')} AS folded FROM board_entries WHERE name IS NOT NULL),
ranked AS (SELECT n.account_id, n.folded, ${nameRankSql('n.folded', 'w.name')} AS rank FROM named n CROSS JOIN wanted w)
SELECT e.public_id, e.name, e.country, e.look, b.xp, k.relation
FROM ranked m JOIN board_entries e ON e.account_id = m.account_id AND m.rank IS NOT NULL ${FOUND}
ORDER BY m.rank, m.folded COLLATE "C", e.public_id COLLATE "C" LIMIT ${FRIEND_SEARCH_RESULTS_MAX}`;
/** The search by the number $4, with the whole name $3 when the text had one: at most one player. The same query runs whether the number exists or not. */
const SEARCH_NUMBER = `WITH ${KNOWN}
SELECT e.public_id, e.name, e.country, e.look, b.xp, k.relation
FROM account_numbers n JOIN board_entries e ON e.account_id = n.account_id ${FOUND}
AND n.number = $4 AND ($3::text IS NULL OR ${foldNameSql('e.name')} = ${foldNameSql('$3::text')})`;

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
        pool.query<FriendDbRow>(FRIENDS, [accountId]), pool.query<PlayerRow>(INCOMING, [accountId]), pool.query<PlayerRow>(OUTGOING, [accountId]),
        pool.query<{ allow_requests: boolean; show_status: boolean }>('SELECT allow_requests, show_status FROM board_entries WHERE account_id = $1', [accountId]),
      ]);
      return {
        friends: friends.rows.map(friendRow).sort(byName), incoming: incoming.rows.map(requestRow), outgoing: outgoing.rows.map(requestRow),
        allowRequests: allow.rows[0]?.allow_requests ?? true, showStatus: allow.rows[0]?.show_status ?? true,
      };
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
    async setShowStatus(accountId, show, now) {
      // As allow_requests: the publish upsert never names this column (migration 053).
      await pool.query(`INSERT INTO board_entries(account_id, show_status, updated_at) VALUES($1, $2, $3)
        ON CONFLICT (account_id) DO UPDATE SET show_status = excluded.show_status`, [accountId, show, now]);
    },
    async presence(accountId) {
      const [entry, friends] = await Promise.all([
        pool.query<{ public_id: string; show_status: boolean }>(`SELECT public_id, show_status FROM board_entries
          WHERE account_id = $1 AND name IS NOT NULL AND ${liveAccount('$1::uuid')}`, [accountId]),
        pool.query<{ other: string }>(FRIEND_IDS, [accountId]),
      ]);
      const e = entry.rows[0];
      return e ? { publicId: e.public_id, friends: friends.rows.map(r => r.other), showStatus: e.show_status } : null;
    },
    async friendIds(accountId) { return (await pool.query<{ other: string }>(FRIEND_IDS, [accountId])).rows.map(r => r.other); },
    async accountByPublicId(publicId) {
      const r = await pool.query<{ account_id: string }>(`SELECT b.account_id FROM board_entries b
        WHERE b.public_id = $1 AND b.name IS NOT NULL AND ${liveAccount('b.account_id')}`, [publicId]);
      return r.rows[0]?.account_id ?? null;
    },
    async friendPublicIds(accountId) {
      const r = await pool.query<{ account_id: string; public_id: string }>(`SELECT b.account_id, b.public_id FROM friendships f
        JOIN board_entries b ON b.account_id = CASE WHEN f.account_lo = $1 THEN f.account_hi ELSE f.account_lo END
        WHERE (f.account_lo = $1 OR f.account_hi = $1) AND b.name IS NOT NULL AND ${liveAccount('b.account_id')}`, [accountId]);
      return new Map(r.rows.map(row => [row.account_id, row.public_id]));
    },
    async hosts(viewer, accounts) {
      if (!accounts.length) return new Map<string, RoomHost>();
      const { rows } = await pool.query<{ account_id: string; name: string; country: string; show_status: boolean; friend: boolean }>(HOSTS, [viewer, accounts]);
      return new Map(rows.map(r => [r.account_id, { name: r.name, country: r.country, showStatus: r.show_status, friend: r.friend }]));
    },
    async relation(viewer, target, now) {
      if (viewer === target) return { relation: 'self', canRequest: false };
      const r = (await pool.query<{ friend: boolean; outgoing: boolean; incoming: boolean; declined_at: string | null; allows: boolean; viewer_published: boolean }>(RELATION, [viewer, target])).rows[0]!;
      const relation = r.friend ? 'friend' : r.outgoing ? 'outgoing' : r.incoming ? 'incoming' : 'none';
      const can = canRequest(relation, r.allows, r.declined_at === null ? null : Number(r.declined_at), r.viewer_published, now);
      if (relation !== 'friend') return { relation, canRequest: can };
      const s = (await pool.query<{ won: number; lost: number }>(PAIR_SCORE, [viewer, target])).rows[0];
      return { relation, canRequest: can, score: s ? { won: s.won, lost: s.lost } : noScore() };
    },
    async search(viewer, q) {
      const search = readFriendSearch(q);
      if (!search) return [];
      const { name, tag } = search;
      const tagged = tag ? (await pool.query<SearchDbRow>(SEARCH_NUMBER, [viewer, FINDS[tag.form], tag.name, tag.number])).rows : [];
      const named = name === null ? [] : (await pool.query<SearchDbRow>(SEARCH_NAME, [viewer, FINDS.name, name])).rows;
      const rows = [...tagged, ...named.filter(n => !tagged.some(t => t.public_id === n.public_id))].slice(0, FRIEND_SEARCH_RESULTS_MAX);
      return rows.map(r => ({ player: player(r), relation: r.relation ?? 'none' }));
    },
    async purgeDeclined(now) {
      // The cooldown's end as `inCooldown` reads it: a decline at `now - FRIEND_DECLINE_COOLDOWN_MS` no longer blocks. No lock: a send
      // after the cooldown decides the same with and without this row, and its upsert of a deleted row is an insert.
      return (await pool.query("DELETE FROM friend_requests WHERE state = 'declined' AND answered_at <= $1", [now - FRIEND_DECLINE_COOLDOWN_MS])).rowCount ?? 0;
    },
  };
}
