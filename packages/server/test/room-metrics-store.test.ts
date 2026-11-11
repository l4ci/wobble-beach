import { describe, expect, it } from 'vitest';
import { memoryRoomMetricsStore, type RoomMetricBatch, type RoomMetricsStore } from '../src/room-metrics-store';
const DAY=86_400_000,midnight=Date.UTC(2026,10,3),now=midnight+12*3_600_000;
export function roomMetricsContract(name:string,make:()=>Promise<RoomMetricsStore>){
 describe(`224 ${name} room metric persistence`,()=>{
  const batch=(overrides:Partial<RoomMetricBatch>={}):RoomMetricBatch=>({runId:'one',startedAt:midnight,watermark:now,closed:false,events:[],gap:null,...overrides});
  it('returns 30 uninstrumented UTC days without inventing zero history',async()=>{
   const store=await make(),history=await store.read(now);expect(history.since).toBeNull();expect(history.days).toHaveLength(30);
   expect(history.days[29]!.day).toBe('2026-11-03');expect(history.days.every(d=>d.code===null&&d.quick===null&&d.coverage==='uninstrumented')).toBe(true);
  });
  it('deduplicates retries, counts UTC days and excludes future events',async()=>{
   const store=await make(),b=batch({startedAt:midnight-DAY,events:[{id:'code',kind:'code',at:midnight-1},{id:'quick',kind:'quick',at:midnight},{id:'future',kind:'code',at:now+1}]});
   await store.persist(b);await store.persist(b);
   const result=await store.read(now);expect(result.days[28]).toEqual({day:'2026-11-02',code:1,quick:0,coverage:'complete'});expect(result.days[29]).toEqual({day:'2026-11-03',code:0,quick:1,coverage:'complete'});
   expect(result.days[27]!.coverage).toBe('uninstrumented');
  });
  it('removes events older than the 30-day window on persist',async()=>{
   const store=await make(),old=midnight-35*DAY+3_600_000,probe=old+1000;
   await store.persist(batch({startedAt:midnight-40*DAY,watermark:old,events:[{id:'old',kind:'code',at:old}]}));
   expect((await store.read(probe)).days[29]!.code).toBe(1);
   await store.persist(batch({startedAt:midnight-40*DAY,watermark:now,events:[{id:'fresh',kind:'code',at:now-1}]}));
   expect((await store.read(probe)).days[29]!.code).toBe(0);
   expect((await store.read(now)).days[29]!.code).toBe(1);
  });
  it('marks a partial first day, unflushed tail and persistent overflow gaps',async()=>{
   const store=await make();await store.persist(batch({startedAt:midnight-2*DAY+1,watermark:midnight-DAY,gap:{from:midnight-DAY+1,to:midnight-DAY+2}}));
   let history=await store.read(now);expect(history.days[27]!.coverage).toBe('incomplete');expect(history.days[28]!.coverage).toBe('incomplete');expect(history.days[29]!.coverage).toBe('incomplete');
   await store.persist(batch({startedAt:midnight-2*DAY+1}));
   history=await store.read(now);expect(history.days[28]!.coverage).toBe('incomplete');expect(history.days[29]!.coverage).toBe('complete');
  });
  for(const closed of [false,true])it(`marks restart gaps even when previous closure is ${closed}`,async()=>{
   const store=await make();await store.persist(batch({startedAt:midnight-DAY,watermark:midnight-2,closed}));
   await store.persist(batch({runId:'two',startedAt:midnight+1}));
   const history=await store.read(now);expect(history.days[28]!.coverage).toBe('incomplete');expect(history.days[29]!.coverage).toBe('incomplete');
   await store.persist(batch({runId:'two',startedAt:midnight+1,closed:true}));
   expect((await store.read(now)).days[29]!.coverage).toBe('incomplete');
  });
  it('limits a crashed run tail to restart, keeping later fully covered days complete',async()=>{
   const store=await make();await store.persist(batch({startedAt:midnight-3*DAY,watermark:midnight-2*DAY}));
   await store.persist(batch({runId:'restart',startedAt:midnight-DAY,watermark:now}));
   const history=await store.read(now);expect(history.days[27]!.coverage).toBe('incomplete');expect(history.days[28]!.coverage).toBe('complete');expect(history.days[29]!.coverage).toBe('complete');
  });
  it('never regresses a persisted watermark or reopens a clean closure on stale retry',async()=>{
   const store=await make();await store.persist(batch({closed:true}));await store.persist(batch({watermark:midnight,closed:false}));
   expect((await store.read(now)).days[29]!.coverage).toBe('complete');
  });
 });
}
roomMetricsContract('memory',async()=>memoryRoomMetricsStore());
