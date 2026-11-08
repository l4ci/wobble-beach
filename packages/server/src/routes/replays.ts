import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ACCOUNT_REPLAYS_PATH, SHARED_REPLAYS_PATH, ROUTES, REPLAY_BODY_BYTES, SHARES_PER_HOUR, type ShareReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { AccountSaveError, type AccountProof } from '../account-save-store';
import { QuotaError } from '../store';
import { cookieSecret } from './accounts';

export function replaysRoutes(app:FastifyInstance,deps:AppDeps,deviceOf:(req:FastifyRequest)=>Promise<string|null>):void {
  const now=deps.auth?.now??Date.now;
  const store=deps.store.replays;
  const options={bodyLimit:REPLAY_BODY_BYTES,config:{rateLimit:false as const}};
  async function run(req:FastifyRequest,reply:FastifyReply,action:(proof:AccountProof,device:string)=>Promise<unknown>):Promise<unknown> {
    reply.header('Cache-Control','no-store');
    const device=await deviceOf(req);const session=await app.accountGuard.requireSession(req,reply);if(!session)return;
    if(!device)return reply.code(401).send({error:'unauthorized'});
    const proof:AccountProof={accountId:session.accountId,sessionHash:deps.hashSecret(cookieSecret(req)!),now};
    try{return await action(proof,device);}catch(error){
      if(error instanceof QuotaError)return reply.code(413).send({error:'replay-too-large'});
      if(error instanceof AccountSaveError)return reply.code(error.code==='unauthorized'?401:409).send({error:error.code});
      throw error;
    }
  }
  app.get(ACCOUNT_REPLAYS_PATH,options,(req,reply)=>run(req,reply,async(proof,device)=>({replays:await store.listAccount(proof,device)})));
  app.get<{Params:{id:string}}>(`${ACCOUNT_REPLAYS_PATH}/:id`,options,(req,reply)=>run(req,reply,async(proof,device)=>{const row=await store.readAccount(proof,device,req.params.id);return row?reply.send(row.body):reply.code(404).send({error:'not-found'});}));
  app.put<{Params:{id:string}}>(`${ACCOUNT_REPLAYS_PATH}/:id`,options,(req,reply)=>run(req,reply,async(proof,device)=>{await store.putAccount(proof,device,req.params.id,req.body);return reply.code(204).send();}));
  app.delete<{Params:{id:string}}>(`${ACCOUNT_REPLAYS_PATH}/:id`,options,(req,reply)=>run(req,reply,async(proof,device)=>{await store.deleteAccount(proof,device,req.params.id);return reply.code(204).send();}));
  app.post(ROUTES.replayShare.path,{
    bodyLimit:REPLAY_BODY_BYTES,
    config:{rateLimit:{max:SHARES_PER_HOUR,timeWindow:'1 hour',keyGenerator:async req=>{const device=await deviceOf(req);return device?`device:${device}`:`ip:${req.ip}`;}}},
  },async(req,reply)=>{
    reply.header('Cache-Control','no-store');if(!await deviceOf(req))return reply.code(401).send({error:'unauthorized'});
    try{return {shareId:await store.share(req.body,now())} satisfies ShareReply;}
    catch(error){if(error instanceof QuotaError)return reply.code(413).send({error:'replay-too-large'});throw error;}
  });
  app.get<{Params:{shareId:string}}>(`${SHARED_REPLAYS_PATH}/:shareId`,async(req,reply)=>{
    reply.header('Cache-Control','no-store');const row=await store.readShare(req.params.shareId,now());
    return row?reply.send(row.body):reply.code(404).send({error:'not-found'});
  });
}
