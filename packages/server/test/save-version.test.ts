import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { saveVersionContract } from './save-version-contract';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';

describe('save protocol capability boundary', () => {
 it('rejects every legacy save route before device lookup, auth or storage, even while cloud is unavailable', async () => {
  const store=memoryStore();const lookup=vi.spyOn(store,'deviceBySecretHash');
  const app=await buildApp({store,hashSecret:s=>s,newSecret:()=>'',cloudReady:()=>false});
  for(const [method,url] of [['GET','/sync'],['POST','/sync'],['GET','/v2/sync'],['POST','/v2/sync'],['GET','/v2/account/saves'],['PUT','/v2/account/saves'],['POST','/v2/account/saves/select'],['GET','/v2/account/saves/snapshots'],['POST','/v2/account/saves/restore'],['GET','/account/saves'],['PUT','/account/saves'],['POST','/account/saves/select'],['GET','/account/saves/snapshots'],['POST','/account/saves/restore']] as const){
   const response=await app.inject({method,url,headers:{authorization:'Bearer old'},...(method==='POST'||method==='PUT'?{payload:{docs:[],revision:99}}:{})});
   expect(response.statusCode,`${method} ${url}`).toBe(426);expect(response.json()).toEqual({error:'save-upgrade-required'});
  }
  expect(lookup).not.toHaveBeenCalled();await app.close();
 });
 it('1516 answers every /v3 save route 426 before device lookup or auth only while the economy is live', async () => {
  const OPEN={epoch:1,openedAt:50,closedAt:null,boundaryId:0};
  const routes=[['PUT','/v3/account/saves'],['GET','/v3/account/saves'],['GET','/v3/account/saves/poll'],['POST','/v3/account/saves/select'],['GET','/v3/sync'],['POST','/v3/sync'],['GET','/v3/account/saves/snapshots']] as const;
  for(const [live,epoch,expected] of [[true,OPEN,426],[false,OPEN,'not 426'],[true,null,'not 426']] as const){
   const store=memoryStore(undefined,undefined,{}, {economyLive:live});const lookup=vi.spyOn(store,'deviceBySecretHash');vi.spyOn(store.cutover,'epoch').mockResolvedValue(epoch);
   const app=await buildApp({store,hashSecret:s=>s,newSecret:()=>'',matches:{enabled:true,sweepMs:0}});
   for(const [method,url] of routes){
    const response=await app.inject({method,url,headers:{authorization:'Bearer old'},...(method==='POST'||method==='PUT'?{payload:{docs:[],collection:[],revision:0}}:{})});
    if(expected===426){expect(response.statusCode,`${method} ${url}`).toBe(426);expect(response.json()).toEqual({error:'save-upgrade-required'});}
    else expect(response.statusCode,`${method} ${url} live=${live}`).not.toBe(426);
   }
   if(expected===426)expect(lookup).not.toHaveBeenCalled();
   expect((await app.inject({method:'GET',url:'/v4/sync',headers:{authorization:'Bearer old'}})).statusCode).not.toBe(426);
   await app.close();
  }
 });
 it('rejects versionless and future profile writes on current guest sync',async()=>{
  const store=memoryStore();const device=await store.createDevice('device');
  const app=await buildApp({store,hashSecret:s=>s,newSecret:()=>''});
  for(const ballEquipmentVersion of [undefined,1,3]){
   const response=await app.inject({method:'POST',url:'/v3/sync',headers:{authorization:'Bearer device'},payload:{docs:[{key:'profile:p',updatedAt:10,body:{id:'p',name:'P',ball:0,ballEquipmentVersion}}]}});
   expect(response.statusCode).toBe(200);expect(response.json()).toEqual({accepted:[],rejected:[],invalid:['profile:p']});
  }
  expect((await store.since(device,0,500)).docs).toEqual([]);
  const current=await app.inject({method:'POST',url:'/v3/sync',headers:{authorization:'Bearer device'},payload:{docs:[{key:'profile:p',updatedAt:11,body:{id:'p',name:'P',ball:'ball:swirl',ballEquipmentVersion:2,inventory:[]}}]}});
  expect(current.json().accepted).toEqual(['profile:p']);
  const stored=(await store.since(device,0,500)).docs[0]!.body as Record<string,unknown>;
  expect(stored.ball).toBe('ball:logo');expect(stored.inventory).not.toContain('ball:swirl');
  await app.close();
 });
});

saveVersionContract('memory',async() => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
