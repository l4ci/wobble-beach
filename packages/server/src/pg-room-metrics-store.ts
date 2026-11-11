import type pg from 'pg';
import { roomMetricsHistory, utcDayStart, metricsRetentionCutoff, type RoomMetricsStore, type RoomMetricRun, type RoomMetricGap } from './room-metrics-store';
const LOCK=710_224;
/** The retention DELETEs run at most this often; the 30-day window does not need a sweep on every write. */
export const METRICS_PRUNE_EVERY_MS=60*60*1000;
export function pgRoomMetricsStore(pool:pg.Pool):RoomMetricsStore {
 let prunedAt=-Infinity;
 return {
  async persist(batch){
   const c=await pool.connect();
   try {
    await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock($1)',[LOCK]);
    const exists=(await c.query('SELECT id FROM room_metric_runs WHERE id=$1',[batch.runId])).rowCount;
    let gap=batch.gap;
    if(!exists){
     const previous=(await c.query<{watermark:string|null}>('SELECT max(watermark) AS watermark FROM room_metric_runs')).rows[0]?.watermark ?? null;
     if(previous!==null&&Number(previous)<batch.startedAt){const from=Number(previous);gap=gap?{from:Math.min(from,gap.from),to:Math.max(batch.startedAt,gap.to)}:{from,to:batch.startedAt};}
    }
    await c.query(`INSERT INTO room_metric_runs(id,started_at,watermark,closed) VALUES($1,$2,$3,$4)
     ON CONFLICT(id) DO UPDATE SET watermark=greatest(room_metric_runs.watermark,EXCLUDED.watermark),closed=room_metric_runs.closed OR EXCLUDED.closed`,[batch.runId,batch.startedAt,batch.watermark,batch.closed]);
    if(batch.events.length)await c.query(`INSERT INTO room_metric_events(id,at,kind)
     SELECT * FROM unnest($1::text[],$2::bigint[],$3::text[]) ON CONFLICT(id) DO NOTHING`,[batch.events.map(e=>e.id),batch.events.map(e=>e.at),batch.events.map(e=>e.kind)]);
    if(gap&&gap.to>gap.from)await c.query(`INSERT INTO room_metric_gaps(run_id,from_at,to_at) VALUES($1,$2,$3)
     ON CONFLICT(run_id) DO UPDATE SET from_at=least(room_metric_gaps.from_at,EXCLUDED.from_at),to_at=greatest(room_metric_gaps.to_at,EXCLUDED.to_at)`,[batch.runId,gap.from,gap.to]);
    const prune=batch.watermark-prunedAt>=METRICS_PRUNE_EVERY_MS;
    if(prune){
     const cutoff=metricsRetentionCutoff(batch.watermark);
     await c.query('DELETE FROM room_metric_events WHERE at<$1',[cutoff]);
     await c.query('DELETE FROM room_metric_gaps WHERE to_at<=$1',[cutoff]);
    }
    await c.query('COMMIT');
    if(prune)prunedAt=batch.watermark;
   }catch(error){await c.query('ROLLBACK').catch(()=>undefined);throw error;}finally{c.release();}
  },
  async read(now){
   const c=await pool.connect();
   try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const rawRuns=await c.query<{id:string;started_at:string;watermark:string;closed:boolean}>(`SELECT * FROM (SELECT * FROM room_metric_runs ORDER BY started_at,id LIMIT 1) first_run
     UNION SELECT * FROM (SELECT * FROM room_metric_runs ORDER BY started_at DESC,id DESC LIMIT 1) latest_run`);
    const rawGaps=await c.query<{from_at:string;to_at:string}>('SELECT from_at,to_at FROM room_metric_gaps WHERE to_at>$1 AND from_at<$2',[utcDayStart(now)-29*86_400_000,now]);
    const rawCounts=await c.query<{day:string;code:string;quick:string}>(`SELECT to_char(to_timestamp(at/1000.0) AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
     count(*) FILTER(WHERE kind='code') AS code,count(*) FILTER(WHERE kind='quick') AS quick FROM room_metric_events WHERE at >= $1 AND at <= $2 GROUP BY day`,[utcDayStart(now)-29*86_400_000,now]);
    await c.query('COMMIT');
    const runs:RoomMetricRun[]=rawRuns.rows.map(r=>({id:r.id,startedAt:Number(r.started_at),watermark:Number(r.watermark),closed:r.closed}));
    const gaps:RoomMetricGap[]=rawGaps.rows.map(g=>({from:Number(g.from_at),to:Number(g.to_at)}));
    return roomMetricsHistory(now,runs,gaps,new Map(rawCounts.rows.map(r=>[r.day,{code:Number(r.code),quick:Number(r.quick)}])));
   }catch(error){await c.query('ROLLBACK').catch(()=>undefined);throw error;}finally{c.release();}
  },
 };
}
