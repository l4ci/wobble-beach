import type pg from 'pg';
import type { AdminBotDay } from '@wobble/shared';
import { DAY_MS, seriesStart, type AdminStore } from './admin-store';
import { liveAccount, liveDevice } from './pg-read-fence';

export function pgAdminStore(pool:pg.Pool):AdminStore {
 return {
  async devicesPerDay(now){
   const r=await pool.query<{day:string;devices:string;guests:string}>(`SELECT to_char(d.created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
    count(*) AS devices,count(*) FILTER(WHERE d.account_id IS NULL) AS guests FROM devices d
    WHERE d.created_at >= $1 AND d.created_at <= $2 AND ${liveDevice('d.secret_hash')}
    AND ${liveAccount('d.account_id')} GROUP BY 1`,[new Date(seriesStart(now)),new Date(now)]);
   return r.rows.map(row=>({day:row.day,devices:Number(row.devices),guestDevices:Number(row.guests)}));
  },
  async botMatchesPerDay(now){
   // `rules ? key`, not `rules->key IS NULL`: the planner expects almost no row from the second and probes the results one by one (#3171).
   const r=await pool.query<{day:string;personality:AdminBotDay['personality'];level:number;matches:string;player_wins:string}>(`SELECT
    to_char(to_timestamp(r.verified_at / 1000.0) AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
    coalesce(t.rules->'personality'->>1,'classic') AS personality,(t.rules->>'level')::integer AS level,
    count(*) AS matches,count(*) FILTER(WHERE r.winner=0) AS player_wins
    FROM match_tickets t JOIN match_results r ON r.ticket_id=t.id
    WHERE t.mode='bot' AND NOT t.rules ? 'moves' AND NOT t.rules ? 'run' AND t.status='settled' AND t.account_id IS NOT NULL AND ${liveAccount('t.account_id')}
    AND r.verified_at >= $1 AND r.verified_at <= $2 GROUP BY 1,2,3`,[seriesStart(now),now]);
   return r.rows.map(row=>({day:row.day,personality:row.personality,level:row.level,matches:Number(row.matches),playerWins:Number(row.player_wins)}));
  },
  async stats(now){
   // All component totals share one MVCC snapshot, including deletion fences. Each table is read once (#3171).
   const liveRow=`${liveDevice('d.secret_hash')} AND ${liveAccount('d.account_id')}`;
   const result=await pool.query<Record<string,string>>(`SELECT pg_database_size(current_database()) AS database_bytes,g.*,t.*,c.* FROM
    (SELECT count(*) FILTER (WHERE d.account_id IS NULL) AS guests,
      count(*) FILTER (WHERE d.created_at >= $1 AND d.created_at <= $3) AS week,
      count(*) FILTER (WHERE d.created_at >= $2 AND d.created_at <= $3) AS month
     FROM devices d WHERE ${liveRow}) g,
    (SELECT count(*) FILTER (WHERE body IS NOT NULL) AS documents,count(*) FILTER (WHERE body IS NULL) AS tombstones,
      coalesce(sum(octet_length(key)+coalesce(octet_length(body),0)),0) AS document_bytes
     FROM docs JOIN devices d ON d.id=docs.device_id WHERE ${liveRow}) t,
    (SELECT coalesce(sum(j.documents),0) AS account_documents,coalesce(sum(octet_length(c.body)),0) AS account_document_bytes
     FROM account_collections c CROSS JOIN LATERAL (SELECT count(*) AS documents FROM json_array_elements(c.body::json) e WHERE e->>'body' IS NOT NULL) j
     WHERE ${liveAccount('c.account_id')}) c`,[new Date(now-7*DAY_MS),new Date(now-30*DAY_MS),new Date(now)]);
   const r=result.rows[0];if(!r)throw new Error('admin stats query returned no row');return {devices:{guests:Number(r.guests),new7Days:Number(r.week),new30Days:Number(r.month)},
    storage:{databaseBytes:Number(r.database_bytes),documents:Number(r.documents),tombstones:Number(r.tombstones),documentBytes:Number(r.document_bytes),accountDocuments:Number(r.account_documents),accountDocumentBytes:Number(r.account_document_bytes)}};
  },
 };
}
