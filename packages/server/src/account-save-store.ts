import type { AccountCollection, AccountSave, AccountSaveCandidates, AccountSaveKnown, AccountSavePoll, AccountSelection, AccountSaveErrorCode } from '@wobble/shared';
import { decodeStats, growthViolations } from '@wobble/shared';
import { QuotaError } from './store';
export interface AccountProof { accountId: string; sessionHash: string; now(): number }
export interface AccountSaveLimits { maxDocs: number; maxBytes: number }
export const DEFAULT_ACCOUNT_SAVE_LIMITS: AccountSaveLimits = { maxDocs: 500, maxBytes: 1024*1024 };
export const ACCOUNT_BODY_BYTES = 3*1024*1024;
export class AccountSaveError extends Error { constructor(readonly code: AccountSaveErrorCode) { super(code); } }
export interface AccountSaveStore {
  /** Memory adapter binds a synchronous predicate so its critical section never yields between authentication and commit. */
  bindSessionCheck?(check: (hash: string, accountId: string, now: number) => boolean): void;
  read(proof: AccountProof, deviceId: string): Promise<AccountSaveCandidates>;
  /** `read`, but answers `{ unchanged: true }` without loading collections when the revisions and link state equal `known`. */
  poll(proof: AccountProof, deviceId: string, known: AccountSaveKnown): Promise<AccountSavePoll>;
  /** Keeps one save in the account at `revision+1`, links the device and deletes its guest docs, in one transaction. Archives nothing. */
  select(proof: AccountProof, deviceId: string, selection: AccountSelection, limits: AccountSaveLimits): Promise<AccountSave>;
  write(proof: AccountProof, deviceId: string, collection: AccountCollection, revision: number, limits: AccountSaveLimits): Promise<AccountSave>;
}
export function checkCollectionQuota(collection: AccountCollection, limits: AccountSaveLimits): void {
  if (collection.length > limits.maxDocs || Buffer.byteLength(JSON.stringify(collection)) > limits.maxBytes) throw new QuotaError('account collection quota exceeded');
}
export function assertRevision(actual: number, expected: number): void {
  if (actual !== expected || actual >= Number.MAX_SAFE_INTEGER) throw new AccountSaveError('conflict');
}
export function loadAccountSaveLimits(env: Readonly<Record<string,string|undefined>>): AccountSaveLimits {
  const out={...DEFAULT_ACCOUNT_SAVE_LIMITS};
  const names:Record<keyof AccountSaveLimits,string>={maxDocs:'ACCOUNT_MAX_DOCS',maxBytes:'ACCOUNT_MAX_BYTES'};
  const maxima:AccountSaveLimits={maxDocs:10000,maxBytes:ACCOUNT_BODY_BYTES-65536};
  for(const key of Object.keys(names) as (keyof AccountSaveLimits)[]) {
    if(env[names[key]]===undefined||env[names[key]]==='')continue;const n=Number(env[names[key]]);
    if(!Number.isSafeInteger(n)||n<1||n>maxima[key])throw new Error(`${names[key]} must be an integer in 1..${maxima[key]}`);out[key]=n;
  }
  return out;
}

/** Refuses a collection whose stats documents grew implausibly since the stored one: elapsed time is the server's `now` minus the server write time of the stored collection (null: one-day minimum); without a stored stats document the absolute first-write ceilings apply. Runs inside the write's own transaction. */
export function assertAccountGrowth(previous: { collection: AccountCollection; writtenAt: number | null } | null, next: AccountCollection, now: number): void {
  const before = new Map(previous?.collection.map(d => [d.key, d]));
  const elapsed = previous?.writtenAt != null ? now - previous.writtenAt : 0;
  for (const d of next) {
    if (!d.key.startsWith('stats:') || d.body === null) continue;
    const prev = before.get(d.key);
    const base = prev && prev.body !== null ? decodeStats(JSON.stringify(prev.body)) : null;
    if (growthViolations(base, decodeStats(JSON.stringify(d.body)), elapsed).length) throw new AccountSaveError('implausible');
  }
}
