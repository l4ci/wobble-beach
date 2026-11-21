import type { BoardEntry, BoardEntryWrite } from '@wobble/shared';
import { boardName } from '@wobble/shared';
import type { AccountProof } from './account-save-store';

/** The account's public board entry (#1342). `hidden` is written only by `setHidden`, never by `publish`. */
export interface BoardEntryStore {
  /** No row reads as an all-null entry with chosen=false, hidden=false. */
  read(proof:AccountProof, device:string):Promise<BoardEntry>;
  /** Upserts profile id, name (stored form), country and chosen; leaves `hidden` as it is. */
  publish(proof:AccountProof, device:string, write:BoardEntryWrite):Promise<BoardEntry>;
  /** Upserts only `hidden` (a row may exist before the first publish). */
  setHidden(proof:AccountProof, device:string, hidden:boolean):Promise<BoardEntry>;
  /** Called inside the account-deletion transaction/fence. */
  deleteAllForAccount(accountId:string):Promise<void>;
}
export const emptyBoardEntry=():BoardEntry=>({profileId:null,name:null,country:null,chosen:false,hidden:false});
/** The stored form of a write: the name trimmed and NFC-normalised. Throws on a name the guard would have refused. */
export function storedName(name:string):string {
  const stored=boardName(name);if(stored===null)throw new Error('invalid board name');return stored;
}
export function memoryBoardEntryStore(authorize:(proof:AccountProof,device:string)=>void, wait:()=>Promise<void>|undefined=()=>undefined):BoardEntryStore {
  const rows=new Map<string,BoardEntry>();
  const gate=async(proof:AccountProof,device:string)=>{const pending=wait();if(pending)await pending;authorize(proof,device);};
  return {
    async read(proof,device){await gate(proof,device);return {...(rows.get(proof.accountId)??emptyBoardEntry())};},
    async publish(proof,device,write){
      await gate(proof,device);const prior=rows.get(proof.accountId);
      const next:BoardEntry={profileId:write.profileId,name:storedName(write.name),country:write.country,chosen:write.chosen,hidden:prior?.hidden??false};
      rows.set(proof.accountId,next);return {...next};
    },
    async setHidden(proof,device,hidden){
      await gate(proof,device);const next={...(rows.get(proof.accountId)??emptyBoardEntry()),hidden};
      rows.set(proof.accountId,next);return {...next};
    },
    async deleteAllForAccount(id){rows.delete(id);},
  };
}
