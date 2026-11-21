import type pg from 'pg';
import type { BoardEntry } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { emptyBoardEntry, storedName, type BoardEntryStore } from './board-entry-store';

interface Row { profile_id:string|null; name:string|null; country:string|null; chosen:boolean; hidden:boolean }
const COLUMNS='profile_id,name,country,chosen,hidden';
/** Field by field: the reply never carries more than the entry. */
const entry=(r:Row):BoardEntry=>({profileId:r.profile_id,name:r.name,country:r.country,chosen:r.chosen,hidden:r.hidden});

/** The row goes with the account row (FK cascade), so the deletion store needs no explicit purge; `deleteAllForAccount` is the explicit twin. */
export function pgBoardEntryStore(pool:pg.Pool):BoardEntryStore {
  return {
    read(proof,device){return withAccountTransaction(pool,proof,device,async client=>{
      const rows=await client.query<Row>(`SELECT ${COLUMNS} FROM board_entries WHERE account_id=$1`,[proof.accountId]);
      return rows.rows[0]?entry(rows.rows[0]):emptyBoardEntry();
    },'share');},
    publish(proof,device,write){return withAccountTransaction(pool,proof,device,async client=>{
      // The conflict update never names `hidden`: it belongs to setHidden alone.
      const rows=await client.query<Row>(`INSERT INTO board_entries(account_id,profile_id,name,country,chosen,updated_at) VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT(account_id) DO UPDATE SET profile_id=excluded.profile_id,name=excluded.name,country=excluded.country,chosen=excluded.chosen,updated_at=excluded.updated_at
        RETURNING ${COLUMNS}`,[proof.accountId,write.profileId,storedName(write.name),write.country,write.chosen,proof.now()]);
      return entry(rows.rows[0]!);
    });},
    setHidden(proof,device,hidden){return withAccountTransaction(pool,proof,device,async client=>{
      const rows=await client.query<Row>(`INSERT INTO board_entries(account_id,hidden,updated_at) VALUES($1,$2,$3)
        ON CONFLICT(account_id) DO UPDATE SET hidden=excluded.hidden,updated_at=excluded.updated_at
        RETURNING ${COLUMNS}`,[proof.accountId,hidden,proof.now()]);
      return entry(rows.rows[0]!);
    });},
    async deleteAllForAccount(id){await pool.query('DELETE FROM board_entries WHERE account_id=$1',[id]);},
  };
}
