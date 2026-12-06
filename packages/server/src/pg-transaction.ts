import type pg from 'pg';

/** One transaction on `client`: `begin` opens it (an isolation level goes there), `run` returning commits it, `run` throwing
 *  rolls it back. A failing ROLLBACK (the connection is gone) never replaces the original error, so a database timeout still
 *  reaches `errorReply` as itself (503 `cloud-unavailable`, not 500). `run` must not end the transaction itself. */
export async function inTransaction<T>(client:pg.PoolClient,run:(client:pg.PoolClient)=>Promise<T>,begin='BEGIN'):Promise<T> {
 try {
  await client.query(begin);
  const result=await run(client);
  await client.query('COMMIT');
  return result;
 }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
}

/** `inTransaction` on a client of its own from `pool`, released afterwards. Every PostgreSQL store opens its transactions here. */
export async function withTransaction<T>(pool:pg.Pool,run:(client:pg.PoolClient)=>Promise<T>,begin='BEGIN'):Promise<T> {
 const client=await pool.connect();
 try { return await inTransaction(client,run,begin); } finally { client.release(); }
}
