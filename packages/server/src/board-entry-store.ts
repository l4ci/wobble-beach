import { randomBytes } from 'node:crypto';
import type { MemoryAccountGuard } from './memory-account-guard';
import type { BoardEntry, BoardEntryWrite, BoardVisibility } from '@wobble/shared';
import { BOARD_COUNTRY_CHANGE_MS, boardName, visibilityOf } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { copyLook } from './look';

/**
 * The account's public board entry (#1342). The visibility (#2325 T3) is written only by `setVisibility`, never by `publish`. It is
 * stored in the `visibility` column (#2326) with `hidden` beside it (true for `friends` and `private`), so every `NOT hidden` reader
 * keeps a Friends profile off the board too.
 */
export interface BoardEntryStore {
  /** No row reads as an all-null, public entry with chosen=false. */
  read(proof:AccountProof, device:string):Promise<BoardEntry>;
  /**
   * Upserts profile id, name (stored form), country, chosen and the look (none when the write has none, #2325 T2: the route
   * keeps only owned items first); leaves the visibility as it is. A country change inside the lock
   * (#1699) throws `CountryLockedError` and keeps nothing of the write.
   */
  publish(proof:AccountProof, device:string, write:BoardEntryWrite):Promise<BoardEntry>;
  /** Upserts only the visibility (a row may exist before the first publish). */
  setVisibility(proof:AccountProof, device:string, visibility:BoardVisibility):Promise<BoardEntry>;
  /** Called inside the account-deletion transaction/fence. */
  deleteAllForAccount(accountId:string):Promise<void>;
}
/**
 * The visibility a stored row means: `hidden` counts as at least private (#2326 review). An older server (before 052, or after a
 * rollback) hides a profile by writing `hidden` alone, so a `public` row with `hidden` set reads as private; `friends` stays.
 * `storedVisibilitySql` in pg-board-entry-store.ts is the same rule in SQL.
 */
export const storedVisibility=(visibility:BoardVisibility,hidden:boolean):BoardVisibility=>hidden&&visibility==='public'?'private':visibility;
/** The entry's visibility fields: `hidden` (true unless public) stays on the wire for clients from before #2325 T3. */
export const visibilityFields=(visibility:BoardVisibility):Pick<BoardEntry,'hidden'|'visibility'>=>({hidden:visibility!=='public',visibility});
export const emptyBoardEntry=():BoardEntry=>({profileId:null,name:null,country:null,chosen:false,...visibilityFields('public'),countryChangeAt:null,look:null});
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
/** A new public id (#2325): 16 random bytes in base64url, the form `PUBLIC_ID_PATTERN` takes. PostgreSQL draws its own (migration 049). */
export const newPublicId=():string=>randomBytes(16).toString('base64url');
/**
 * The memory store also lists every entry with its last write time and public id, for the memory leaderboard (#1333) and the
 * public profile (#2325), and reads the public id of an account (null without a row).
 */
export interface MemoryBoardEntries {
  entries():Iterable<[accountId:string,entry:BoardEntry,updatedAt:number,publicId:string]>;
  publicIdOf(accountId:string):string|null;
}
/** `ranked`: whether the account has a ranked duel, rated or held (the memory rating store's twin of the PostgreSQL check). */
export function memoryBoardEntryStore(guard: MemoryAccountGuard, ranked:(accountId:string)=>boolean=()=>false):BoardEntryStore&MemoryBoardEntries {
  const rows=new Map<string,BoardEntry>();const updatedAt=new Map<string,number>();const changedAt=new Map<string,number>();
  // Drawn with the account's first row, like the PostgreSQL column default, and kept for the row's life.
  const publicIds=new Map<string,string>();
  const touch=(accountId:string,now:number)=>{updatedAt.set(accountId,now);if(!publicIds.has(accountId))publicIds.set(accountId,newPublicId());};
  // The reply is the caller's own copy: the look goes through copyLook, like the PostgreSQL read through storedLook (#2472).
  const reply=(proof:AccountProof):BoardEntry=>{const row=rows.get(proof.accountId)??emptyBoardEntry();return {...row,countryChangeAt:countryChangeAt(changedAt.get(proof.accountId)??null,proof.now()),look:copyLook(row.look)};};
  return {
    async read(proof,device){
      return guard(proof, device, () => {
        return reply(proof);
      });
    },
    async publish(proof,device,write){
      return guard(proof, device, async () => {
        const prior=rows.get(proof.accountId),now=proof.now();
        const stamp=await nextCountryChange({country:prior?.country??null,changedAt:changedAt.get(proof.accountId)??null},write.country,now,async()=>ranked(proof.accountId));
        rows.set(proof.accountId,{profileId:write.profileId,name:storedName(write.name),country:write.country,chosen:write.chosen,...visibilityFields(prior?storedVisibility(visibilityOf(prior),prior.hidden):'public'),countryChangeAt:null,look:copyLook(write.look)});
        if(stamp!==null)changedAt.set(proof.accountId,stamp);
        touch(proof.accountId,now);return reply(proof);
      });
    },
    async setVisibility(proof,device,visibility){
      return guard(proof, device, () => {
        rows.set(proof.accountId,{...(rows.get(proof.accountId)??emptyBoardEntry()),...visibilityFields(visibility)});
        touch(proof.accountId,proof.now());return reply(proof);
      });
    },
    async deleteAllForAccount(id){rows.delete(id);updatedAt.delete(id);changedAt.delete(id);publicIds.delete(id);},
    *entries(){for(const [id,entry]of rows)yield [id,{...entry},updatedAt.get(id)!,publicIds.get(id)!];},
    publicIdOf:id=>publicIds.get(id)??null,
  };
}
