import { ROUTES, normalizeCurrentCollection, parseKnown, previousSavePath, type AccountCollection, type AccountSave, type AccountSaveReply, type AccountSelection, type SaveEconomy } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DepsOf } from '../app';
import { ACCOUNT_BODY_BYTES, AccountSaveError, DEFAULT_ACCOUNT_SAVE_LIMITS, type AccountProof, type SaveFence } from '../account-save-store';
import { economyLive } from '../economy-cutover';
import { namedProfileIds } from '../account-save-view';
import { fenceCollection, profileViews, viewsOf, type ProfileView } from '../economy-fence';
import { authenticate } from '../http/auth';
import { QuotaError } from '../store';
const revision=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0;
type ViewOf=(profileId:string)=>ProfileView;
export function accountSavesRoutes(app:FastifyInstance,deps:DepsOf<'accountLimits'|'hashSecret','accounts'|'economy'|'cutover'|'ledger'|'achievements'|'matches'>,deviceOf:(req:FastifyRequest)=>Promise<string|null>):void {
 const limits=deps.accountLimits??DEFAULT_ACCOUNT_SAVE_LIMITS;
 const options={bodyLimit:ACCOUNT_BODY_BYTES,config:{rateLimit:false,surface:'saves' as const}};
 const run=async(req:FastifyRequest,action:(proof:AccountProof,device:string)=>Promise<unknown>):Promise<unknown>=>{
  const {proof,device}=await authenticate(app,req,deps,deviceOf);
  return action(proof,device);
 };
 const tooMany=(input:unknown):void=>{if(Array.isArray(input)&&input.length>limits.maxDocs)throw new QuotaError('too many collection docs');};
 /** The request's collection, normalised and checked; while live fenced first, so the plausibility checks see the stored values. */
 function collection(input:unknown,viewOf:ViewOf|null,keepHigherCareer=false):AccountCollection|null {
  tooMany(input);
  return normalizeCurrentCollection(viewOf&&Array.isArray(input)?fenceCollection(input as AccountCollection,viewOf,keepHigherCareer):input);
 }
 /** While the economy is live (#1347 T2): the server's view of the profiles in `collections`; null when not live, without reading them. */
 async function liveViews(proof:AccountProof,collections:()=>Promise<unknown[]>):Promise<ViewOf|null> {
  if(!(await economyLive(deps)))return null;
  return viewsOf(await profileViews(deps.store,proof.accountId,(await collections()).flatMap(namedProfileIds)));
 }
 /** The store's fence: every collection a write path keeps, the stored one of a select `account` included, fenced and checked again. */
 // `keepHigherCareer`: the save choice of a kept local save keeps its higher career step (#1725); no other path does.
 const storeFence=(viewOf:ViewOf,keepHigherCareer=false):SaveFence=>c=>{const out=normalizeCurrentCollection(fenceCollection(c,viewOf,keepHigherCareer));if(!out)throw new AccountSaveError('implausible');return out;};
 /** `economy` of a read or changed poll reply, so the save choice can tell the player before it selects (#1347 T7). */
 const economyOf=async():Promise<SaveEconomy>=>await economyLive(deps)?'live':'shadow';
 const replied=async(save:Promise<AccountSave>,viewOf:ViewOf|null):Promise<AccountSaveReply>=>({...(await save),economy:viewOf?'live':'shadow'});
 // Each route under the current and the previous prefix; app.ts answers the previous one 426 while the economy is live.
 const both=(path:string):string[]=>[path,previousSavePath(path)];
 for(const path of both(ROUTES.accountSavesRead.path))app.get(path,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,async(proof,device)=>({...(await deps.store.accounts.read(proof,device)),economy:await economyOf()}));});
 for(const path of both(ROUTES.accountSavesPoll.path))app.get(path,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,async(proof,device)=>{
  const known=parseKnown(req.query);if(!known)return reply.code(400).send({error:'collection'});
  const polled=await deps.store.accounts.poll(proof,device,known);
  return 'unchanged' in polled?polled:{...polled,economy:await economyOf()};
 });});
 for(const path of both(ROUTES.accountSavesSelect.path))app.post(path,options,async(req,reply)=>run(req,async(proof,device)=>{
  // An unlisted key is refused before any read (#2475); `localBackups` of client v0.13.0 is accepted and ignored.
  if(!ROUTES.accountSavesSelect.req(req.body))return reply.code(400).send({error:'collection'});
  const body=req.body as Partial<AccountSelection>;tooMany(body.local);
  // Choosing the account save keeps the stored collection: its profiles need a view too.
  const viewOf=await liveViews(proof,async()=>[body.local,...(body.choice==='account'?[(await deps.store.accounts.read(proof,device)).account?.collection]:[])]);
  const local=collection(body.local,viewOf,body.choice==='local');
  if(!local||!revision(body.accountRevision)||!revision(body.deviceRevision)||(body.choice!=='local'&&body.choice!=='account'))return reply.code(400).send({error:'collection'});
  return replied(deps.store.accounts.select(proof,device,{local,accountRevision:body.accountRevision,deviceRevision:body.deviceRevision,choice:body.choice},limits,viewOf?storeFence(viewOf,body.choice==='local'):undefined),viewOf);
 }));
 for(const path of both(ROUTES.accountSavesWrite.path))app.put(path,options,async(req,reply)=>run(req,async(proof,device)=>{
  if(!ROUTES.accountSavesWrite.req(req.body))return reply.code(400).send({error:'collection'});
  const body=req.body;tooMany(body.collection);
  const viewOf=await liveViews(proof,async()=>[body.collection]);const docs=collection(body.collection,viewOf);
  if(!docs||!revision(body.revision))return reply.code(400).send({error:'collection'});
  return replied(deps.store.accounts.write(proof,device,docs,body.revision,limits,viewOf?storeFence(viewOf):undefined),viewOf);
 }));
}
