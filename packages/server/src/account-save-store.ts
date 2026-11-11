import type { AccountCollection, AccountSave, AccountSaveCandidates, AccountSaveKnown, AccountSavePoll, AccountSelection, AccountSnapshot, AccountSaveErrorCode } from '@wobble/shared';
import { QuotaError } from './store';
export interface AccountProof { accountId: string; sessionHash: string; now(): number }
export interface AccountSaveLimits { maxDocs: number; maxBytes: number; maxSnapshots: number; maxSnapshotBytes: number }
export const DEFAULT_ACCOUNT_SAVE_LIMITS: AccountSaveLimits = { maxDocs: 500, maxBytes: 1024*1024, maxSnapshots: 100, maxSnapshotBytes: 16*1024*1024 };
export const ACCOUNT_BODY_BYTES = 3*1024*1024;
export class AccountSaveError extends Error { constructor(readonly code: AccountSaveErrorCode) { super(code); } }
export interface AccountSaveStore {
  /** Memory adapter binds a synchronous predicate so its critical section never yields between authentication and commit. */
  bindSessionCheck?(check: (hash: string, accountId: string, now: number) => boolean): void;
  read(proof: AccountProof, deviceId: string): Promise<AccountSaveCandidates>;
  /** `read`, but answers `{ unchanged: true }` without loading collections when the revisions and link state equal `known`. */
  poll(proof: AccountProof, deviceId: string, known: AccountSaveKnown): Promise<AccountSavePoll>;
  select(proof: AccountProof, deviceId: string, selection: AccountSelection, limits: AccountSaveLimits): Promise<AccountSave>;
  write(proof: AccountProof, deviceId: string, collection: AccountCollection, revision: number, limits: AccountSaveLimits): Promise<AccountSave>;
  snapshots(proof: AccountProof, deviceId: string): Promise<AccountSnapshot[]>;
  restore(proof: AccountProof, deviceId: string, snapshotId: string, revision: number, local: AccountCollection, limits: AccountSaveLimits): Promise<AccountSave>;
}
export function checkCollectionQuota(collection: AccountCollection, limits: AccountSaveLimits): void {
  if (collection.length > limits.maxDocs || Buffer.byteLength(JSON.stringify(collection)) > limits.maxBytes) throw new QuotaError('account collection quota exceeded');
}
export function checkSnapshotQuota(snapshots: readonly AccountSnapshot[], limits: AccountSaveLimits): void {
  const bytes = snapshots.reduce((n,s)=>n+Buffer.byteLength(JSON.stringify(s.collection))+Buffer.byteLength(s.name)+Buffer.byteLength(s.id)+8,0);
  if (snapshots.length > limits.maxSnapshots || bytes > limits.maxSnapshotBytes) throw new QuotaError('account snapshot quota exceeded');
}
export function assertRevision(actual: number, expected: number): void {
  if (actual !== expected || actual >= Number.MAX_SAFE_INTEGER) throw new AccountSaveError('conflict');
}
export function loadAccountSaveLimits(env: Readonly<Record<string,string|undefined>>): AccountSaveLimits {
  const out={...DEFAULT_ACCOUNT_SAVE_LIMITS};
  const names:Record<keyof AccountSaveLimits,string>={maxDocs:'ACCOUNT_MAX_DOCS',maxBytes:'ACCOUNT_MAX_BYTES',maxSnapshots:'ACCOUNT_MAX_SNAPSHOTS',maxSnapshotBytes:'ACCOUNT_MAX_SNAPSHOT_BYTES'};
  const maxima:AccountSaveLimits={maxDocs:10000,maxBytes:ACCOUNT_BODY_BYTES-65536,maxSnapshots:10000,maxSnapshotBytes:128*1024*1024};
  for(const key of Object.keys(names) as (keyof AccountSaveLimits)[]) {
    if(env[names[key]]===undefined||env[names[key]]==='')continue;const n=Number(env[names[key]]);
    if(!Number.isSafeInteger(n)||n<1||n>maxima[key])throw new Error(`${names[key]} must be an integer in 1..${maxima[key]}`);out[key]=n;
  }
  return out;
}
