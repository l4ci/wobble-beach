import type { BoardEntry, BoardEntryWrite } from '@wobble/shared';
import { BOARD_COUNTRY_CHANGE_MS, boardName } from '@wobble/shared';
import type { AccountProof } from './account-save-store';

/** The account's public board entry (#1342). `hidden` is written only by `setHidden`, never by `publish`. */
export interface BoardEntryStore {
  /** No row reads as an all-null entry with chosen=false, hidden=false. */
  read(proof:AccountProof, device:string):Promise<BoardEntry>;
  /**
   * Upserts profile id, name (stored form), country and chosen; leaves `hidden` as it is. A country change inside the lock
   * (#1699) throws `CountryLockedError` and keeps nothing of the write.
   */
  publish(proof:AccountProof, device:string, write:BoardEntryWrite):Promise<BoardEntry>;
  /** Upserts only `hidden` (a row may exist before the first publish). */
  setHidden(proof:AccountProof, device:string, hidden:boolean):Promise<BoardEntry>;
  /** Called inside the account-deletion transaction/fence. */
  deleteAllForAccount(accountId:string):Promise<void>;
}
export const emptyBoardEntry=():BoardEntry=>({profileId:null,name:null,country:null,chosen:false,hidden:false,countryChangeAt:null});
/** A publish that changes the country inside the lock (#1699); the route answers 409 `country-locked` with the date. */
export class CountryLockedError extends Error {
  readonly code='country-locked';
  constructor(readonly countryChangeAt:number){super('country-locked');}
}
/** The reply's `countryChangeAt` of a stored change time: the end of the lock while it runs, else null. */
export const countryChangeAt=(changedAt:number|null,now:number):number|null=>changedAt!==null&&changedAt+BOARD_COUNTRY_CHANGE_MS>now?changedAt+BOARD_COUNTRY_CHANGE_MS:null;
/**
 * The stored change time after a publish of `country` (#1699, ruling 6): the first publish, an unchanged country and every
 * change before the account's first ranked duel keep it; a change inside the lock throws; any other change by a ranked
 * account starts a new lock. `ranked` is asked only for a change.
 */
export async function nextCountryChange(prior:{country:string|null;changedAt:number|null},country:string,now:number,ranked:()=>Promise<boolean>):Promise<number|null> {
  if(prior.country===null||prior.country===country)return prior.changedAt;
  const lockedUntil=countryChangeAt(prior.changedAt,now);
  if(lockedUntil!==null)throw new CountryLockedError(lockedUntil);
  return await ranked()?now:prior.changedAt;
}
/** The stored form of a write: the name trimmed and NFC-normalised. Throws on a name the guard would have refused. */
export function storedName(name:string):string {
  const stored=boardName(name);if(stored===null)throw new Error('invalid board name');return stored;
}
/** The memory store also lists every entry with its last write time, for the memory leaderboard (#1333). */
export interface MemoryBoardEntries { entries():Iterable<[accountId:string,entry:BoardEntry,updatedAt:number]> }
/** `ranked`: whether the account has a ranked duel, rated or held (the memory rating store's twin of the PostgreSQL check). */
export function memoryBoardEntryStore(authorize:(proof:AccountProof,device:string)=>void, wait:()=>Promise<void>|undefined=()=>undefined, ranked:(accountId:string)=>boolean=()=>false):BoardEntryStore&MemoryBoardEntries {
  const rows=new Map<string,BoardEntry>();const updatedAt=new Map<string,number>();const changedAt=new Map<string,number>();
  const gate=async(proof:AccountProof,device:string)=>{const pending=wait();if(pending)await pending;authorize(proof,device);};
  const reply=(proof:AccountProof):BoardEntry=>({...(rows.get(proof.accountId)??emptyBoardEntry()),countryChangeAt:countryChangeAt(changedAt.get(proof.accountId)??null,proof.now())});
  return {
    async read(proof,device){await gate(proof,device);return reply(proof);},
    async publish(proof,device,write){
      await gate(proof,device);const prior=rows.get(proof.accountId),now=proof.now();
      const stamp=await nextCountryChange({country:prior?.country??null,changedAt:changedAt.get(proof.accountId)??null},write.country,now,async()=>ranked(proof.accountId));
      rows.set(proof.accountId,{profileId:write.profileId,name:storedName(write.name),country:write.country,chosen:write.chosen,hidden:prior?.hidden??false,countryChangeAt:null});
      if(stamp!==null)changedAt.set(proof.accountId,stamp);
      updatedAt.set(proof.accountId,now);return reply(proof);
    },
    async setHidden(proof,device,hidden){
      await gate(proof,device);rows.set(proof.accountId,{...(rows.get(proof.accountId)??emptyBoardEntry()),hidden});
      updatedAt.set(proof.accountId,proof.now());return reply(proof);
    },
    async deleteAllForAccount(id){rows.delete(id);updatedAt.delete(id);changedAt.delete(id);},
    *entries(){for(const [id,entry]of rows)yield [id,{...entry},updatedAt.get(id)!];},
  };
}
