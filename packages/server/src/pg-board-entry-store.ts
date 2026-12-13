import type pg from 'pg';
import { isBoardVisibility, isProfileLook, type BoardEntry } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { countryChangeAt, emptyBoardEntry, nextCountryChange, storedName, storedVisibility, visibilityFields, type BoardEntryStore } from './board-entry-store';

interface Row { profile_id:string|null; name:string|null; country:string|null; chosen:boolean; visibility:string; hidden:boolean; country_changed_at:string|null; look:unknown }
const COLUMNS='profile_id,name,country,chosen,visibility,hidden,country_changed_at,look';
/** `storedVisibility` in SQL for the board entry row `alias`: a public row with `hidden` set (written by an older server) is private. */
export const storedVisibilitySql=(alias:string):string=>`CASE WHEN ${alias}.hidden AND ${alias}.visibility = 'public' THEN 'private' ELSE ${alias}.visibility END`;
/** The stored look (#2325 T2, migration 050), read back through the wire guard: anything else reads as none. */
export const storedLook=(v:unknown)=>isProfileLook(v)?{skin:v.skin,parts:[...v.parts],color:v.color,ball:v.ball}:null;
const changedAt=(r:Row|undefined):number|null=>r?.country_changed_at==null?null:Number(r.country_changed_at);
/** Field by field: the reply never carries more than the entry. */
const entry=(r:Row,now:number):BoardEntry=>({profileId:r.profile_id,name:r.name,country:r.country,chosen:r.chosen,...visibilityFields(storedVisibility(isBoardVisibility(r.visibility)?r.visibility:'private',r.hidden)),countryChangeAt:countryChangeAt(changedAt(r),now),look:storedLook(r.look)});

/** The row goes with the account row (FK cascade), so the deletion store needs no explicit purge; `deleteAllForAccount` is the explicit twin. */
export function pgBoardEntryStore(pool:pg.Pool):BoardEntryStore {
  return {
    read(proof,device){return withAccountTransaction(pool,proof,device,async client=>{
      const rows=await client.query<Row>(`SELECT ${COLUMNS} FROM board_entries WHERE account_id=$1`,[proof.accountId]);
      return rows.rows[0]?entry(rows.rows[0],proof.now()):emptyBoardEntry();
    },'share');},
    // The account row's write lock (withAccountTransaction) serialises every write of the account, so the prior row read here stays current.
    publish(proof,device,write){return withAccountTransaction(pool,proof,device,async client=>{
      const now=proof.now();
      const prior=(await client.query<Row>(`SELECT ${COLUMNS} FROM board_entries WHERE account_id=$1`,[proof.accountId])).rows[0];
      // Ranked: a rated duel leaves a `ratings` row, a held one only a `rating_changes` row (#1699).
      const stamp=await nextCountryChange({country:prior?.country??null,changedAt:changedAt(prior)},write.country,now,async()=>(await client.query<{ranked:boolean}>(
        'SELECT EXISTS(SELECT 1 FROM ratings WHERE account_id=$1) OR EXISTS(SELECT 1 FROM rating_changes WHERE account_id=$1) AS ranked',[proof.accountId])).rows[0]!.ranked);
      // The conflict update never names `visibility`, `hidden` or `allow_requests`: they belong to setVisibility and the friends switch.
      const look=write.look?JSON.stringify({skin:write.look.skin,parts:write.look.parts,color:write.look.color,ball:write.look.ball}):null;
      const rows=await client.query<Row>(`INSERT INTO board_entries(account_id,profile_id,name,country,chosen,updated_at,country_changed_at,look) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
        ON CONFLICT(account_id) DO UPDATE SET profile_id=excluded.profile_id,name=excluded.name,country=excluded.country,chosen=excluded.chosen,updated_at=excluded.updated_at,country_changed_at=excluded.country_changed_at,look=excluded.look
        RETURNING ${COLUMNS}`,[proof.accountId,write.profileId,storedName(write.name),write.country,write.chosen,now,stamp,look]);
      return entry(rows.rows[0]!,now);
    });},
    setVisibility(proof,device,visibility){return withAccountTransaction(pool,proof,device,async client=>{
      // `hidden` mirrors the visibility on every write (#2326): the leaderboard and other `NOT hidden` readers stay right.
      const rows=await client.query<Row>(`INSERT INTO board_entries(account_id,visibility,hidden,updated_at) VALUES($1,$2,$2<>'public',$3)
        ON CONFLICT(account_id) DO UPDATE SET visibility=excluded.visibility,hidden=excluded.hidden,updated_at=excluded.updated_at
        RETURNING ${COLUMNS}`,[proof.accountId,visibility,proof.now()]);
      return entry(rows.rows[0]!,proof.now());
    });},
    async deleteAllForAccount(id){await pool.query('DELETE FROM board_entries WHERE account_id=$1',[id]);},
  };
}
