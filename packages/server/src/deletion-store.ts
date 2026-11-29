import { appendDeletionIntent, readDeletionJournal, type DeletionIntent } from './deletion-journal';
import type { AccountProof } from './account-save-store';
export const DELETION_JOURNAL_LOCK = 710223;
export interface DeletionJournal { read():Promise<DeletionIntent[]>; append(intent:DeletionIntent):Promise<void> }
export interface DeletionHooks { beforePurge?:()=>Promise<void>; beforePurgeCommit?:()=>Promise<void>; afterCommit?:()=>Promise<void> }
export interface MemoryDeletionAuth {
  run(proof:AccountProof,grantHash:string,work:(email:string)=>Promise<void>):Promise<void>;
  purge(accountId:string):void;
  wait():Promise<void>|undefined;
  /** The in-memory deletion fence (#1665): the account is inside a pending deletion. The one fence every memory store reads. */
  fenced(accountId:string):boolean;
}
export interface AccountDeletionStore {
  bindAuth?(auth:MemoryDeletionAuth):void;
  delete(proof:AccountProof,grantHash:string,journal:DeletionJournal,hooks?:DeletionHooks):Promise<void>;
  reconcile(journal:DeletionJournal):Promise<void>;
}
/** A durable fence/intent may exist. Never reopen this app until reconciliation succeeds. */
export class DeletionPendingError extends Error { constructor(cause?:unknown){super('deletion requires reconciliation',cause===undefined?undefined:{cause});} }
export function fileDeletionJournal(path:string):DeletionJournal {
  return {read:()=>readDeletionJournal(path),append:intent=>appendDeletionIntent(path,intent)};
}
