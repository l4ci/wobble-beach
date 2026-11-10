import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ROUTES, REPLAY_BODY_BYTES, SHARES_PER_HOUR, type ShareReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { clientKey } from '../client-ip';
import type { AccountProof } from '../account-save-store';
import { AuthError, authenticate } from '../http/auth';

export function replaysRoutes(app:FastifyInstance,deps:AppDeps,deviceOf:(req:FastifyRequest)=>Promise<string|null>):void {
  const now=deps.auth?.now??Date.now;
  const store=deps.store.replays;
  const options={bodyLimit:REPLAY_BODY_BYTES,config:{rateLimit:false as const,surface:'replays' as const}};
  const run=async(req:FastifyRequest,reply:FastifyReply,action:(proof:AccountProof,device:string)=>Promise<unknown>):Promise<unknown>=>{
    reply.header('Cache-Control','no-store');
    const {proof,device}=await authenticate(app,req,deps,deviceOf);
    return action(proof,device);
  };
  app.get(ROUTES.accountReplays.path,options,(req,reply)=>run(req,reply,async(proof,device)=>({replays:await store.listAccount(proof,device)})));
  app.get<{Params:{id:string}}>(ROUTES.accountReplayRead.path,options,(req,reply)=>run(req,reply,async(proof,device)=>{const row=await store.readAccount(proof,device,req.params.id);return row?reply.send(row.body):reply.code(404).send({error:'not-found'});}));
  app.put<{Params:{id:string}}>(ROUTES.accountReplayPut.path,options,(req,reply)=>run(req,reply,async(proof,device)=>{await store.putAccount(proof,device,req.params.id,req.body);return reply.code(204).send();}));
  app.delete<{Params:{id:string}}>(ROUTES.accountReplayDelete.path,options,(req,reply)=>run(req,reply,async(proof,device)=>{await store.deleteAccount(proof,device,req.params.id);return reply.code(204).send();}));
  app.post(ROUTES.replayShare.path,{
    bodyLimit:REPLAY_BODY_BYTES,
    config:{rateLimit:{max:SHARES_PER_HOUR,timeWindow:'1 hour',keyGenerator:async req=>{const device=await deviceOf(req);return device?`device:${device}`:`ip:${clientKey(req.ip)}`;}}},
  },async(req,reply)=>{
    reply.header('Cache-Control','no-store');if(!await deviceOf(req))throw new AuthError(401,'unauthorized');
    return {shareId:await store.share(req.body,now())} satisfies ShareReply;
  });
  app.get<{Params:{shareId:string}}>(ROUTES.replayShared.path,async(req,reply)=>{
    reply.header('Cache-Control','no-store');const row=await store.readShare(req.params.shareId,now());
    return row?reply.send(row.body):reply.code(404).send({error:'not-found'});
  });
}
