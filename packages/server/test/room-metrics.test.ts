import { describe, expect, it } from 'vitest';
import { createRoomMetrics } from '../src/room-metrics';
import { memoryRoomMetricsStore, type RoomMetricsStore } from '../src/room-metrics-store';
const DAY=86_400_000,midnight=Date.UTC(2026,10,3);

describe('224 bounded asynchronous room capture',()=>{
  it('retains two events on overflow and permanently labels the lost third as a lower bound',async()=>{
    const store=memoryRoomMetricsStore();let now=midnight;
    const metrics=createRoomMetrics(store,()=>now,{queueLimit:2,flushEveryMs:100000});await metrics.flush();
    now++;metrics.observe('code');metrics.observe('quick');metrics.observe('code');now++;
    const result=await metrics.snapshot(now,3);
    expect(result.days.at(-1)).toEqual({day:'2026-11-03',code:1,quick:1,coverage:'incomplete'});
    await metrics.close();now+=DAY;
    const restarted=createRoomMetrics(store,()=>now,{flushEveryMs:100000});
    const after=await restarted.snapshot(now,0);
    expect(after.days.at(-2)).toEqual({day:'2026-11-03',code:1,quick:1,coverage:'incomplete'});
    await restarted.close();
  });
  it('deduplicates a committed batch whose acknowledgement was lost and keeps its outage visible',async()=>{
    const durable=memoryRoomMetricsStore();let now=midnight,loseAck=false;
    const store:RoomMetricsStore={read:t=>durable.read(t),async persist(batch){await durable.persist(batch);if(loseAck)throw new Error('lost acknowledgement');}};
    const metrics=createRoomMetrics(store,()=>now,{flushEveryMs:100000});await metrics.flush();
    now++;metrics.observe('code');loseAck=true;now++;
    expect(await metrics.flush()).toBe(false);loseAck=false;now++;
    const result=await metrics.snapshot(now,1);
    expect(result.days.at(-1)).toEqual({day:'2026-11-03',code:1,quick:0,coverage:'incomplete'});
    await metrics.close();
  });
  it('does not infer zero from an old clean run across an entirely unrecorded failed lifetime',async()=>{
    const durable=memoryRoomMetricsStore();let now=midnight;
    const first=createRoomMetrics(durable,()=>now,{flushEveryMs:100000});await first.flush();now+=100;await first.close();
    now+=DAY;
    const failed:RoomMetricsStore={async persist(){throw new Error('offline');},read:t=>durable.read(t)};
    const unseen=createRoomMetrics(failed,()=>now,{flushEveryMs:100000});unseen.observe('code');now+=100;await unseen.close();
    now+=DAY;
    const third=createRoomMetrics(durable,()=>now,{flushEveryMs:100000});const result=await third.snapshot(now,0);
    expect(result.days.at(-2)).toEqual({day:'2026-11-04',code:0,quick:0,coverage:'incomplete'});
    expect(result.coverage).toBe('incomplete');await third.close();
  });
  it('bounds wait and memory during a stuck write, while exposing unavailable history',async()=>{
    const durable=memoryRoomMetricsStore();let release!:()=>void,entered=0;
    const store:RoomMetricsStore={read:t=>durable.read(t),async persist(batch){entered++;if(entered===1)await new Promise<void>(r=>{release=r;});await durable.persist(batch);}};
    const metrics=createRoomMetrics(store,()=>midnight,{queueLimit:2,waitMs:5,flushEveryMs:100000});
    for(let i=0;i<10000;i++)metrics.observe('code');
    const results=await Promise.all([metrics.snapshot(midnight,10000),metrics.snapshot(midnight,10000)]);
    expect(results.every(r=>r.coverage==='unavailable')).toBe(true);expect(entered).toBe(1);
    release();await metrics.flush();
    // Replace only the failed IO boundary: subsequent writes now succeed.
    store.persist=batch=>durable.persist(batch);
    const recovered=await metrics.snapshot(midnight+1,0);
    expect(recovered.days.at(-1)?.code).toBe(2);expect(recovered.coverage).toBe('incomplete');
    await metrics.close();
  });
  it('recovers after storage failure without claiming pre-instrumentation daily zeroes',async()=>{
    const durable=memoryRoomMetricsStore();let offline=true,now=midnight+1;
    const store:RoomMetricsStore={async persist(b){if(offline)throw new Error('offline');await durable.persist(b);},async read(t){if(offline)throw new Error('offline');return durable.read(t);}};
    const metrics=createRoomMetrics(store,()=>now,{flushEveryMs:100000});metrics.observe('quick');
    expect((await metrics.snapshot(now,1)).coverage).toBe('unavailable');
    offline=false;now++;
    const recovered=await metrics.snapshot(now,1);
    expect(recovered.days.at(-1)).toEqual({day:'2026-11-03',code:0,quick:1,coverage:'incomplete'});
    expect(recovered.days.at(-2)).toEqual({day:'2026-11-02',code:null,quick:null,coverage:'uninstrumented'});
    await metrics.close();
  });
});
