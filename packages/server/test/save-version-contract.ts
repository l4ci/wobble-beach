import { expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import { normalizeCollection, type AccountCollection } from '@wobble/shared';
import { buildApp } from '../src/app';
import { loadAuthPolicy } from '../src/auth-config';
import { accountHarness } from './account-saves-contract';

// Frozen pre-273 request projection: numeric equipment, no schema marker or ball ownership.
const oldCopy:AccountCollection=[{key:'profile:p',body:{id:'p',name:'P',ball:0,inventory:[]},updatedAt:17},{key:'stats:p',body:{gold:350},updatedAt:18}];
const oldEdited=():AccountCollection=>oldCopy.map(doc=>({...doc,updatedAt:1000,body:doc.key==='profile:p'?{id:'p',name:'Old',ball:2,inventory:[]}:doc.body}));
const body=(docs:AccountCollection,key:string)=>docs.find(d=>d.key===key)!.body as Record<string,unknown>;
const readCurrent=(docs:AccountCollection)=>{
 expect(body(docs,'profile:p')).toMatchObject({ball:'ball:swirl',ballEquipmentVersion:2,inventory:expect.arrayContaining(['ball:logo','ball:white','ball:swirl'])});
 expect((body(docs,'profile:p').inventory as string[]).filter(id=>id.startsWith('ball:')).sort()).toEqual(['ball:logo','ball:swirl','ball:white']);
 expect(body(docs,'stats:p').gold).toBe(250);
};

export function saveVersionContract(name:string,make:()=>Promise<Awaited<ReturnType<typeof accountHarness>>&{storedState?:()=>Promise<unknown>}>):void {
 contractSuite(`${name} save upgrade preservation`,()=>{
  it('migrates stored guest data without stamps/revision changes and blocks repeated old writers across account selection and restore',async()=>{
   const f=await make();const {store,device,proof}=f;
   const app=await buildApp({store,hashSecret:s=>s,newSecret:()=>'',auth:{store:f.auth,policy:loadAuthPolicy({}),now:proof.now}});
   const headers={authorization:'Bearer device-one',origin:'https://wobble-beach.gg',cookie:'wobble_session=session-one','x-csrf-token':'csrf'};
   try {
    // Direct store insert models trusted data persisted before cutover.
    await store.upsert(device,oldCopy);
    const pull=(await app.inject({url:'/v3/sync',headers})).json();
    expect(pull.docs.map((d:{updatedAt:number})=>d.updatedAt)).toEqual([17,18]);
    expect(body(pull.docs,'profile:p')).toMatchObject({ball:'ball:white',ballEquipmentVersion:2});
    expect(body(pull.docs,'profile:p').inventory).toEqual(expect.arrayContaining(['ball:logo','ball:white']));
    expect((await store.accounts.read(proof,device)).device.revision).toBe(1);
    expect((await app.inject({url:'/v3/sync',headers})).json()).toEqual(pull);
    const bought=normalizeCollection(pull.docs)!;
    Object.assign(body(bought,'profile:p'),{ball:'ball:swirl',inventory:['ball:logo','ball:white','ball:swirl']});body(bought,'stats:p').gold=250;
    const push=await app.inject({method:'POST',url:'/v3/sync',headers,payload:{docs:bought.map(d=>({...d,updatedAt:20}))}});expect(push.json().accepted).toHaveLength(2);
    expect((await app.inject({method:'POST',url:'/sync',headers,payload:{docs:oldEdited()}})).statusCode).toBe(426);
    const v2Before=await f.storedState?.();
    for(const [method,url] of [['GET','/v2/sync'],['POST','/v2/sync'],['GET','/v2/account/saves'],['PUT','/v2/account/saves'],['POST','/v2/account/saves/select'],['GET','/v2/account/saves/snapshots'],['POST','/v2/account/saves/restore']] as const){
     const response=await app.inject({method,url,headers,payload:{docs:oldEdited(),collection:oldEdited(),revision:1}});expect(response.statusCode,`${method} ${url}`).toBe(426);expect(response.json()).toEqual({error:'save-upgrade-required'});
    }
    if(f.storedState)expect(await f.storedState()).toEqual(v2Before);
    readCurrent((await app.inject({url:'/v3/sync',headers})).json().docs);
    const select=await app.inject({method:'POST',url:'/v3/account/saves/select',headers,payload:{local:bought,choice:'device',accountRevision:0,deviceRevision:2}});
    expect(select.statusCode,select.body).toBe(200);readCurrent(select.json().collection);
    const put=await app.inject({method:'PUT',url:'/v3/account/saves',headers,payload:{collection:bought,revision:1}});expect(put.statusCode).toBe(200);
    const persistedBefore=await f.storedState?.();
    for(let cycle=0;cycle<2;cycle++){
     for(const [method,url,payload] of [['GET','/sync',undefined],['POST','/sync',{docs:oldEdited()}],['GET','/account/saves',undefined],['PUT','/account/saves',{collection:oldEdited(),revision:2}],['POST','/account/saves/select',{local:oldEdited(),choice:'local',accountRevision:2,deviceRevision:2}],['GET','/account/saves/snapshots',undefined],['POST','/account/saves/restore',{snapshotId:'old',revision:2,local:oldEdited()}]] as const){
      const response=await app.inject({method,url,headers,payload});expect(response.statusCode,`${method} ${url}`).toBe(426);
     }
     const current=(await app.inject({url:'/v3/account/saves',headers})).json().account;expect(current.revision).toBe(2);readCurrent(current.collection);
    }
    for(const version of [undefined,1,3]){
     const invalid=[{key:'profile:p',body:{id:'p',ball:0,ballEquipmentVersion:version},updatedAt:0}];
     for(const [url,payload] of [['/v3/account/saves',{collection:invalid,revision:2}],['/v3/account/saves/select',{local:invalid,choice:'local',accountRevision:2,deviceRevision:2}],['/v3/account/saves/select',{local:bought,localBackups:[invalid],choice:'account',accountRevision:2,deviceRevision:2}],['/v3/account/saves/restore',{local:invalid,snapshotId:'old',revision:2}]] as const){
      const response=await app.inject({method:url==='/v3/account/saves'?'PUT':'POST',url,headers,payload});expect(response.statusCode,response.body).toBe(400);
     }
    }
    expect((await store.accounts.read(proof,device)).account?.revision).toBe(2);
    if(f.storedState)expect(await f.storedState()).toEqual(persistedBefore);
    // A separate current device chooses the current account, without merging its divergent old copy.
    await store.createDevice('device-two');
    const secondHeaders={...headers,authorization:'Bearer device-two'};
    expect((await app.inject({method:'POST',url:'/account/saves/select',headers:secondHeaders,payload:{local:oldEdited(),choice:'local',accountRevision:2,deviceRevision:0}})).statusCode).toBe(426);
    const second=await app.inject({method:'POST',url:'/v3/account/saves/select',headers:secondHeaders,payload:{local:normalizeCollection(oldEdited()),choice:'account',accountRevision:2,deviceRevision:0}});
    expect(second.statusCode,second.body).toBe(200);readCurrent(second.json().collection);
   }finally{await app.close();}
  });
  it('normalizes historical snapshots as replacements and backs up displaced purchases',async()=>{
   const f=await make();const {store,proof,device}=f;
   // Store API is a trusted persistence seam, not an HTTP mutation boundary.
   await store.accounts.select(proof,device,{local:oldCopy,choice:'local',accountRevision:0,deviceRevision:0},{maxDocs:500,maxBytes:1048576,maxSnapshots:100,maxSnapshotBytes:16777216});
   const historical=(await store.accounts.snapshots(proof,device)).find(s=>s.collection.some(d=>d.key==='profile:p'))!;
   expect(body(historical.collection,'profile:p')).toMatchObject({ball:'ball:white',ballEquipmentVersion:2});
   const current=normalizeCollection(oldCopy)!;Object.assign(body(current,'profile:p'),{ball:'ball:swirl',inventory:['ball:logo','ball:white','ball:swirl']});body(current,'stats:p').gold=250;
   const limits={maxDocs:500,maxBytes:1048576,maxSnapshots:100,maxSnapshotBytes:16777216};
   await store.accounts.write(proof,device,current,1,limits);
   const app=await buildApp({store,hashSecret:s=>s,newSecret:()=>'',auth:{store:f.auth,policy:loadAuthPolicy({}),now:proof.now}});
   let restored;
   try {
    const response=await app.inject({method:'POST',url:'/v3/account/saves/restore',headers:{authorization:'Bearer device-one',origin:'https://wobble-beach.gg',cookie:'wobble_session=session-one','x-csrf-token':'csrf'},payload:{snapshotId:historical.id,revision:2,local:current}});
    expect(response.statusCode,response.body).toBe(200);restored=response.json();
   }finally{await app.close();}
   expect(restored.revision).toBe(3);expect(body(restored.collection,'profile:p').ball).toBe('ball:white');expect(body(restored.collection,'profile:p').inventory).not.toContain('ball:swirl');expect(body(restored.collection,'stats:p').gold).toBe(350);
   expect((await store.accounts.snapshots(proof,device)).some(s=>s.collection.some(d=>d.key==='profile:p'&&(d.body as Record<string,unknown>)?.ball==='ball:swirl'))).toBe(true);
  });
 });
}
