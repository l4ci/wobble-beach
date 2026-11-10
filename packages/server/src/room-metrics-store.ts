export interface RoomMetricEvent { id:string; at:number; kind:'code'|'quick' }
export interface RoomMetricBatch {
 runId:string; startedAt:number; watermark:number; closed:boolean;
 events:RoomMetricEvent[]; gap:{from:number;to:number}|null;
}
export interface RoomMetricsDay { day:string; code:number|null; quick:number|null; coverage:'complete'|'incomplete'|'uninstrumented'|'unavailable' }
export interface RoomMetricsHistory { since:number|null; days:RoomMetricsDay[] }
export interface RoomMetricsStore { persist(batch:RoomMetricBatch):Promise<void>; read(now:number):Promise<RoomMetricsHistory> }
export interface RoomMetricRun { id:string; startedAt:number; watermark:number; closed:boolean }
export interface RoomMetricGap { from:number; to:number }
const DAY=86_400_000;
export const utcDayStart=(at:number):number=>Math.floor(at/DAY)*DAY;
/** Events and gaps before this instant fall outside the 30-day admin window and are deleted on persist. */
export const metricsRetentionCutoff=(watermark:number):number=>utcDayStart(watermark)-29*DAY;
/** Shared coverage policy: gaps are permanent and counts on partial days are lower bounds. */
export function roomMetricsHistory(now:number,runs:RoomMetricRun[],gaps:RoomMetricGap[],counts:Map<string,{code:number;quick:number}>):RoomMetricsHistory {
 const since=runs.length?runs.reduce((n,r)=>Math.min(n,r.startedAt),Infinity):null;
 const latestStart=runs.length?runs.reduce((n,r)=>Math.max(n,r.startedAt),-Infinity):null;
 const missing=[...gaps,...runs.filter(r=>r.startedAt===latestStart&&!r.closed&&r.watermark<now).map(r=>({from:r.watermark,to:now}))];
 const start=utcDayStart(now)-29*DAY;
 const days=Array.from({length:30},(_,i):RoomMetricsDay=>{
  const from=start+i*DAY,to=Math.min(from+DAY,now),day=new Date(from).toISOString().slice(0,10);
  if(since===null||since>now||from+DAY<=since)return {day,code:null,quick:null,coverage:'uninstrumented'};
  const partial=since>from||missing.some(g=>g.from<to&&g.to>from);
  const n=counts.get(day)??{code:0,quick:0};
  return {day,...n,coverage:partial?'incomplete':'complete'};
 });
 return {since,days};
}
export function memoryRoomMetricsStore():RoomMetricsStore {
 const runs=new Map<string,RoomMetricRun>(),events=new Map<string,RoomMetricEvent>(),gaps=new Map<string,RoomMetricGap>();
 const addGap=(id:string,gap:RoomMetricGap|null)=>{
  if(!gap||gap.to<=gap.from)return;
  const prior=gaps.get(id);gaps.set(id,prior?{from:Math.min(prior.from,gap.from),to:Math.max(prior.to,gap.to)}:{...gap});
 };
 return {
  async persist(batch){
   const run=runs.get(batch.runId);
   if(!run){
    const previous=[...runs.values()];
    if(previous.length)addGap(batch.runId,{from:previous.reduce((n,r)=>Math.max(n,r.watermark),-Infinity),to:batch.startedAt});
    runs.set(batch.runId,{id:batch.runId,startedAt:batch.startedAt,watermark:batch.watermark,closed:batch.closed});
   }else{run.watermark=Math.max(run.watermark,batch.watermark);run.closed ||= batch.closed;}
   for(const event of batch.events)if(!events.has(event.id))events.set(event.id,{...event});
   addGap(batch.runId,batch.gap);
   const cutoff=metricsRetentionCutoff(batch.watermark);
   for(const [id,event] of events)if(event.at<cutoff)events.delete(id);
   for(const [id,gap] of gaps)if(gap.to<=cutoff)gaps.delete(id);
  },
  async read(now){
   const counts=new Map<string,{code:number;quick:number}>();const start=utcDayStart(now)-29*DAY;
   for(const event of events.values())if(event.at>=start&&event.at<=now){
    const day=new Date(event.at).toISOString().slice(0,10);const n=counts.get(day)??{code:0,quick:0};n[event.kind]++;counts.set(day,n);
   }
   return roomMetricsHistory(now,[...runs.values()],[...gaps.values()],counts);
  },
 };
}
