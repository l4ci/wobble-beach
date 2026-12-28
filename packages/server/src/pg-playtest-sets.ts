import type pg from 'pg';
import { withTransaction } from './pg-transaction';
import { PLAYTEST_LOG_LINES, type PlaytestNumbers, type PlaytestSet, type PlaytestSetStore } from './playtest-sets';

type Db = pg.Pool | pg.PoolClient;
const LAST = 'SELECT s.set_no AS no,s.numbers FROM playtest_set_log l JOIN playtest_sets s USING(set_no) ORDER BY l.id DESC LIMIT 1';
const BY_NUMBERS = 'SELECT set_no AS no,numbers FROM playtest_sets WHERE numbers=$1::jsonb';
const read = async (db: Db, sql: string, values: unknown[] = []): Promise<PlaytestSet | null> => (await db.query<PlaytestSet>(sql, values)).rows[0] ?? null;

export function pgPlaytestSetStore(pool: pg.Pool, standard: PlaytestNumbers): PlaytestSetStore {
  /** Every write of a set or the log runs here, one after the other. The transaction takes no other lock. */
  const alone = <T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> => withTransaction(pool, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('playtest_sets'))");
    return run(client);
  });
  const ensure = async (client: pg.PoolClient, numbers: PlaytestNumbers): Promise<PlaytestSet> => {
    const values = [JSON.stringify(numbers)], old = await read(client, BY_NUMBERS, values);
    return old ?? (await client.query<PlaytestSet>('INSERT INTO playtest_sets(set_no,numbers,created_at) SELECT COALESCE(max(set_no),0)+1,$1::jsonb,now() FROM playtest_sets RETURNING set_no AS no,numbers', values)).rows[0]!;
  };
  return {
    async active() {
      return await read(pool, LAST) ?? await read(pool, BY_NUMBERS, [JSON.stringify(standard)]) ?? alone(async client => await read(client, LAST) ?? ensure(client, standard));
    },
    save: (numbers, from, accountId, now) => alone(async client => {
      const old = await read(client, LAST) ?? await ensure(client, standard);
      if (old.no !== from) return null;
      const set = await ensure(client, numbers);
      if (set.no !== old.no) await client.query('INSERT INTO playtest_set_log(set_no,account_id,at) VALUES($1,$2,$3)', [set.no, accountId, new Date(now)]);
      return set;
    }),
    async log() {
      const r = await pool.query<{ set: number; numbers: PlaytestNumbers; at: Date; accountId: string | null; name: string | null }>(`SELECT l.set_no AS set,s.numbers,l.at,l.account_id AS "accountId",e.name
        FROM playtest_set_log l JOIN playtest_sets s USING(set_no) LEFT JOIN board_entries e ON e.account_id=l.account_id ORDER BY l.id DESC LIMIT $1`, [PLAYTEST_LOG_LINES]);
      return r.rows.map(row => ({ ...row, at: row.at.getTime() }));
    },
    find: async numbers => (await read(pool, BY_NUMBERS, [JSON.stringify(numbers)]))?.no ?? null,
    has: async no => (await pool.query('SELECT 1 FROM playtest_sets WHERE set_no=$1', [no])).rowCount === 1,
  };
}

export interface PlaytestSetMatches { /** null: version 1 of the moves, from before the sets. */ set: number | null; bot: number; online: number }
/** Finished playtest matches per set of numbers, newest set first and version 1 last. A set without a match is not in the list. */
export async function playtestSetMatches(pool: pg.Pool): Promise<PlaytestSetMatches[]> {
  return (await pool.query<PlaytestSetMatches>(`SELECT s.set_no AS set,count(*) FILTER (WHERE t.mode='bot')::int AS bot,count(*) FILTER (WHERE t.mode='online')::int AS online
    FROM match_tickets t LEFT JOIN playtest_sets s ON s.numbers=t.rules->'moves'
    WHERE t.status='settled' AND t.rules->'moves' IS NOT NULL GROUP BY s.set_no ORDER BY s.set_no DESC NULLS LAST`)).rows;
}
