import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ROUTES, isBoardEntryWrite, isBoardHiddenWrite, type BoardEntry } from '@wobble/shared';
import type { AppDeps } from '../app';
import type { AccountProof } from '../account-save-store';
import { authenticate } from '../http/auth';

/** The account's own public board entry (#1342). Replies are built field by field, so no e-mail or account id can leak. */
const allow=(e:BoardEntry):BoardEntry=>({profileId:e.profileId,name:e.name,country:e.country,chosen:e.chosen,hidden:e.hidden});

export function boardEntryRoutes(app:FastifyInstance,deps:AppDeps,deviceOf:(req:FastifyRequest)=>Promise<string|null>):void {
  const store=deps.store.boardEntries;
  const options={bodyLimit:1024,config:{rateLimit:false as const,surface:'board' as const}};
  /** `action` returns null for a body its guard refused: 400, and the store is never called. */
  const run=async(req:FastifyRequest,reply:FastifyReply,action:(proof:AccountProof,device:string)=>Promise<BoardEntry>|null):Promise<unknown>=>{
    reply.header('Cache-Control','no-store');
    const {proof,device}=await authenticate(app,req,deps,deviceOf);
    const pending=action(proof,device);
    return pending?allow(await pending):reply.code(400).send({error:'invalid-board-entry'});
  };
  app.get(ROUTES.boardEntryRead.path,options,(req,reply)=>run(req,reply,(proof,device)=>store.read(proof,device)));
  // Only the guard's fields reach the store: `hidden` or anything else in the body is dropped here.
  app.put(ROUTES.boardEntryWrite.path,options,(req,reply)=>run(req,reply,(proof,device)=>{
    if(!isBoardEntryWrite(req.body))return null;
    const {profileId,name,country,chosen}=req.body;
    return store.publish(proof,device,{profileId,name,country,chosen});
  }));
  app.put(ROUTES.boardEntryHidden.path,options,(req,reply)=>run(req,reply,(proof,device)=>isBoardHiddenWrite(req.body)?store.setHidden(proof,device,req.body.hidden):null));
}
