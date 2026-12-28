import { expect } from 'vitest';
import type { AuthStore } from '../src/auth-store';
import type { DocStore } from '../src/store';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits } from '../src/account-save-store';
import { MATCH_TICKET_TTL_MS, type AdminBotDay, type MatchBotPersonality, type MatchTicketMode } from '@wobble/shared';
import type { NewTicket, Outcome } from '../src/match-store';
import { seriesStart } from '../src/admin-store';
import type { accountHarness } from './account-saves-contract';
import { input, limits as maxOpen, ok, ticket, withProfile } from './ledger-contract';
export const NOW=Date.UTC(2026,10,3,12);
export const DAY=86_400_000;
export async function activate(auth:AuthStore,key:string,at:number){
 await auth.issue({hash:key,email:`${key}@example.com`,accountId:null,expiresAt:at+1000,requestHash:'r'},at);
 return (await auth.redeem(key,{hash:`session-${key}`,csrfHash:'csrf',now:at,idleMs:100*DAY,absoluteMs:100*DAY,requestHash:'r'}))!;
}
export async function verifyStorage(store:DocStore,auth:AuthStore,setTime:(n:number)=>void,stamp?:(device:string,at:number)=>Promise<void>){
 const create=async(key:string,at:number)=>{setTime(at);const id=await store.createDevice(key);await stamp?.(id,at);return id;};
 const guest=await create('guest',NOW-7*DAY);
 await create('month',NOW-30*DAY);
 await create('older',NOW-30*DAY-1);
 await create('future',NOW+1);
 const linked=await create('linked',NOW-7*DAY+1);
 const a=await activate(auth,'owner',NOW);
 const live={key:'streak:1' as const,body:{cur:2,best:3},updatedAt:1};
 const dead={key:'streak:2' as const,body:null,updatedAt:1};
 await store.upsert(guest,[live,dead]);await store.upsert(linked,[live]);
 const proof={accountId:a.accountId,sessionHash:'session-owner',now:()=>NOW};
 const collection=[{...live,updatedAt:0}];
 await store.accounts.select(proof,linked,{local:collection,accountRevision:0,deviceRevision:1,choice:'local'},limits);
 const stats=await store.admin.stats(NOW);
 expect(stats.devices).toEqual({guests:4,new7Days:2,new30Days:3});
 expect(stats.storage).toMatchObject({documents:1,tombstones:1,documentBytes:34,accountDocuments:1,accountDocumentBytes:60});
 // Account collections also retain deletion markers; they must not inflate active documents.
 await store.accounts.write(proof,linked,[live,dead],1,limits);
 expect((await store.admin.stats(NOW)).storage.accountDocuments).toBe(1);
 return {proof,linked,a};
}

type Harness = Awaited<ReturnType<typeof accountHarness>>;
/** One finished bot-ticket fixture: the bot's personality pair (absent: none stored), level, winner side and verification time. */
interface BotSeed { id:string; at:number; winner:0|1; level?:number; personality?:[MatchBotPersonality,MatchBotPersonality]; mode?:MatchTicketMode; moves?:number;run?:boolean; extra?:Partial<NewTicket> }
const verifiedAs=(id:string,mode:MatchTicketMode,winner:0|1):Outcome=>{const o=ok(id,mode) as Extract<Outcome,{ok:true}>;return {...o,result:{...o.result!,winner}};};
/**
 * Settles verified tickets through the real issue and commit path (#2159), plus tickets the bot series must leave out; the
 * series `botMatchesPerDay(NOW)` must answer, sorted by day, personality and level. Runs on memory and PostgreSQL.
 */
export async function seedBotMatches(f:Harness):Promise<AdminBotDay[]> {
 await withProfile(f,f.proof,f.device,'pa');
 const issue=async(s:BotSeed)=>{
  const base=ticket(s.id,s.mode??'bot','pa');
  const rules={...base.rules,level:s.level??1,...(s.personality?{personality:s.personality}:{}),...(s.moves?{moves:s.moves}:{}),...(s.run?{run:{v:1 as const,step:1,picks:[]}}:{})};
  expect(await f.store.matches.issue(f.proof,f.device,{...base,rules,issuedAt:s.at-100,expiresAt:s.at-100+MATCH_TICKET_TTL_MS,...s.extra},maxOpen)).toMatchObject({kind:'ok'});
 };
 const settle=async(s:BotSeed)=>{
  await issue(s);
  expect(await f.store.matches.commit(f.proof,f.device,s.id,input(1,verifiedAs(s.id,s.mode??'bot',s.winner),{now:s.at}))).toMatchObject({kind:'verdict',verdict:{status:'accepted'}});
 };
 const start=seriesStart(NOW);
 // Counted: free bot matches, a career and an event ticket; the series' first instant and `now` itself are inside.
 await settle({id:'wall-win',at:NOW-DAY,winner:0,level:2,personality:['classic','wall']});
 await settle({id:'wall-loss',at:NOW-DAY+1000,winner:1,level:2,personality:['classic','wall']});
 await settle({id:'no-personality',at:NOW,winner:1,level:0});
 await settle({id:'career',at:NOW-1,winner:0,level:1,personality:['classic','lobber'],extra:{career:'sunny'}});
 await settle({id:'event',at:start,winner:0,level:1,personality:['classic','smasher'],extra:{event:{kind:'event',catalogVersion:2,weekId:'2026-W40',eventId:'moon'}}});
 // Not counted: outside the series, another mode, rejected, void and open tickets.
 await settle({id:'playtest',at:NOW-1,winner:0,level:1,moves:1});
 await settle({id:'bonus-run',at:NOW-1,winner:0,level:0,run:true});
 await settle({id:'before',at:start-1,winner:0,personality:['classic','wall']});
 await settle({id:'future',at:NOW+1,winner:0,personality:['classic','wall']});
 await settle({id:'two-player',at:NOW-1,winner:0,mode:'2p'});
 await issue({id:'rejected',at:NOW-1,winner:0});
 expect(await f.store.matches.commit(f.proof,f.device,'rejected',input(1,{ok:false,reason:'checksum',detail:{ticks:100,claimed:1,computed:2}},{now:NOW-1}))).toMatchObject({kind:'verdict',verdict:{status:'rejected'}});
 await issue({id:'void',at:NOW-1,winner:0});
 expect(await f.store.matches.voidOpen('void',NOW-1)).toBe(true);
 await issue({id:'open',at:NOW-1,winner:0});
 return [
  {day:'2026-10-05',personality:'smasher',level:1,matches:1,playerWins:1},
  {day:'2026-11-02',personality:'wall',level:2,matches:2,playerWins:1},
  {day:'2026-11-03',personality:'classic',level:0,matches:1,playerWins:0},
  {day:'2026-11-03',personality:'lobber',level:1,matches:1,playerWins:1},
 ];
}
export const sortedBotDays=(days:AdminBotDay[]):AdminBotDay[]=>[...days].sort((a,b)=>a.day.localeCompare(b.day)||a.personality.localeCompare(b.personality)||a.level-b.level);
