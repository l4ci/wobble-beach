import type pg from 'pg';
import { DAY_MS, seriesStart, type AdminStore } from './admin-store';

export function pgAdminStore(pool:pg.Pool):AdminStore {
 return {
  async devicesPerDay(now){
   const r=await pool.query<{day:string;devices:string;guests:string}>(`SELECT to_char(d.created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
    count(*) AS devices,count(*) FILTER(WHERE d.account_id IS NULL) AS guests FROM devices d
    WHERE d.created_at >= $1 AND d.created_at <= $2 AND NOT EXISTS(SELECT 1 FROM revoked_device_tokens r WHERE r.token_hash=d.secret_hash)
    AND NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=d.account_id) GROUP BY 1`,[new Date(seriesStart(now)),new Date(now)]);
   return r.rows.map(row=>({day:row.day,devices:Number(row.devices),guestDevices:Number(row.guests)}));
  },
  async stats(now){
   // All component totals share one MVCC snapshot, including deletion fences.
   const result=await pool.query<Record<string,string>>(`WITH active_devices AS (
    SELECT d.* FROM devices d WHERE NOT EXISTS(SELECT 1 FROM revoked_device_tokens r WHERE r.token_hash=d.secret_hash)
    AND NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=d.account_id)
   ), active_collections AS (
    SELECT c.* FROM account_collections c WHERE NOT EXISTS(SELECT 1 FROM pending_account_deletions p WHERE p.account_id=c.account_id)
   ) SELECT
    pg_database_size(current_database()) AS database_bytes,
    (SELECT count(*) FROM active_devices WHERE account_id IS NULL) AS guests,
    (SELECT count(*) FROM active_devices WHERE created_at >= $1 AND created_at <= $3) AS week,
    (SELECT count(*) FROM active_devices WHERE created_at >= $2 AND created_at <= $3) AS month,
    (SELECT count(*) FROM docs JOIN active_devices d ON d.id=docs.device_id WHERE body IS NOT NULL) AS documents,
    (SELECT count(*) FROM docs JOIN active_devices d ON d.id=docs.device_id WHERE body IS NULL) AS tombstones,
    (SELECT coalesce(sum(octet_length(key)+coalesce(octet_length(body),0)),0) FROM docs JOIN active_devices d ON d.id=docs.device_id) AS document_bytes,
    (SELECT count(*) FROM active_collections c CROSS JOIN LATERAL json_array_elements(c.body::json) d WHERE d->>'body' IS NOT NULL) AS account_documents,
    (SELECT coalesce(sum(octet_length(body)),0) FROM active_collections) AS account_document_bytes`,[new Date(now-7*DAY_MS),new Date(now-30*DAY_MS),new Date(now)]);
   const r=result.rows[0];if(!r)throw new Error('admin stats query returned no row');return {devices:{guests:Number(r.guests),new7Days:Number(r.week),new30Days:Number(r.month)},
    storage:{databaseBytes:Number(r.database_bytes),documents:Number(r.documents),tombstones:Number(r.tombstones),documentBytes:Number(r.document_bytes),accountDocuments:Number(r.account_documents),accountDocumentBytes:Number(r.account_document_bytes)}};
  },
 };
}
