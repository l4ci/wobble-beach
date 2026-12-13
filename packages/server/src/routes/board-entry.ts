import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ROUTES, isBoardEntryWrite, isBoardHiddenWrite, isBoardVisibilityWrite, type BoardCountryLocked, type BoardEntry } from '@wobble/shared';
import type { DepsOf } from '../app';
import type { AccountProof } from '../account-save-store';
import { CountryLockedError } from '../board-entry-store';
import { ownedItems, ownedLook } from '../profile-look';
import { authenticate } from '../http/auth';

/**
 * The account's own public board entry (#1342). Replies are built field by field, so no e-mail or account id can leak. The
 * entry's public id (#2365) goes only to its owner, so the owner's game can name it in replays.
 */
const allow=(e:BoardEntry,publicId:string|null):BoardEntry=>({profileId:e.profileId,name:e.name,country:e.country,chosen:e.chosen,hidden:e.hidden,visibility:e.visibility,countryChangeAt:e.countryChangeAt,look:e.look?{skin:e.look.skin,parts:[...e.look.parts],color:e.look.color,ball:e.look.ball}:null,...(e.profileId!==null&&publicId!==null?{publicId}:{})});

export function boardEntryRoutes(app:FastifyInstance,deps:DepsOf<'hashSecret','accounts'|'boardEntries'|'ledger'|'publicProfiles'>,deviceOf:(req:FastifyRequest)=>Promise<string|null>):void {
  const store=deps.store.boardEntries;
  // 2 KiB: a look of 16 part ids of up to 48 characters fits beside the name (#2325 T2).
  const options={bodyLimit:2048,config:{rateLimit:false as const,surface:'board' as const}};
  /** `action` returns null for a body its guard refused: 400, and the store is never called. */
  const run=async(req:FastifyRequest,reply:FastifyReply,action:(proof:AccountProof,device:string)=>Promise<BoardEntry>|null):Promise<unknown>=>{
    reply.header('Cache-Control','no-store');
    const {proof,device}=await authenticate(app,req,deps,deviceOf);
    const pending=action(proof,device);
    if(!pending)return reply.code(400).send({error:'invalid-board-entry'});
    try{const entry=await pending;return allow(entry,entry.profileId===null?null:await deps.store.publicProfiles.publicIdOf(proof.accountId));}
    catch(e){
      // A country change inside the lock (#1699): nothing was written; the body names when the next change is accepted.
      if(e instanceof CountryLockedError)return reply.code(409).send({error:'country-locked',countryChangeAt:e.countryChangeAt} satisfies BoardCountryLocked);
      throw e;
    }
  };
  app.get(ROUTES.boardEntryRead.path,options,(req,reply)=>run(req,reply,(proof,device)=>store.read(proof,device)));
  // Only the guard's fields reach the store: `hidden`, `visibility` or anything else in the body is dropped here. The look keeps only the
  // items the profile owns (#2325 T2), read after the session check and before the store's own transaction, as the save fence does.
  app.put(ROUTES.boardEntryWrite.path,options,(req,reply)=>run(req,reply,(proof,device)=>{
    if(!isBoardEntryWrite(req.body))return null;
    const {profileId,name,country,chosen,look}=req.body;
    return (async()=>{
      const owned=look?ownedLook(look,await ownedItems(deps.store.ledger,proof.accountId,profileId)):undefined;
      return store.publish(proof,device,{profileId,name,country,chosen,...(owned?{look:owned}:{})});
    })();
  }));
  app.put(ROUTES.boardEntryVisibility.path,options,(req,reply)=>run(req,reply,(proof,device)=>isBoardVisibilityWrite(req.body)?store.setVisibility(proof,device,req.body.visibility):null));
  // Clients from before #2325 T3 send `hidden`; kept for one release, then removed with the reply's `hidden`.
  app.put(ROUTES.boardEntryHidden.path,options,(req,reply)=>run(req,reply,(proof,device)=>isBoardHiddenWrite(req.body)?store.setVisibility(proof,device,req.body.hidden?'private':'public'):null));
}
