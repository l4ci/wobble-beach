import type { AccountCollection, AccountSave, AccountSaveCandidates, AccountSaveKnown, AccountSavePoll, AccountSelection, AccountSaveErrorCode } from '@wobble/shared';
import { decodeStats, growthStep, type GrowthBase } from '@wobble/shared';
import { QuotaError } from './store';
export interface AccountProof { accountId: string; sessionHash: string; now(): number }
export interface AccountSaveLimits { maxDocs: number; maxBytes: number }
export const DEFAULT_ACCOUNT_SAVE_LIMITS: AccountSaveLimits = { maxDocs: 500, maxBytes: 1024*1024 };
export const ACCOUNT_BODY_BYTES = 3*1024*1024;
export class AccountSaveError extends Error { constructor(readonly code: AccountSaveErrorCode) { super(code); } }
export interface AccountSaveStore {
  /** Memory adapter binds a synchronous predicate so its critical section never yields between authentication and commit. */
  bindSessionCheck?(check: (hash: string, accountId: string, now: number) => boolean): void;
  /** Checks the live session, deletion fence and device ownership without loading saves. Unlinked devices are allowed. */
  authorize(proof: AccountProof, deviceId: string): Promise<void>;
  read(proof: AccountProof, deviceId: string): Promise<AccountSaveCandidates>;
  /** `read`, but answers `{ unchanged: true }` without loading collections when the revisions and link state equal `known`. */
  poll(proof: AccountProof, deviceId: string, known: AccountSaveKnown): Promise<AccountSavePoll>;
  /** Keeps one save in the account at `revision+1`, links the device and deletes its guest docs, in one transaction. Archives nothing. */
  select(proof: AccountProof, deviceId: string, selection: AccountSelection, limits: AccountSaveLimits, fence?: SaveFence): Promise<AccountSave>;
  write(proof: AccountProof, deviceId: string, collection: AccountCollection, revision: number, limits: AccountSaveLimits, fence?: SaveFence): Promise<AccountSave>;
}
/**
 * Applied to the collection a select or write keeps (the chosen one, the stored one included) before the quota and growth
 * checks and the store: the economy fence (#1347 T2) while the economy is live. Synchronous, so the memory adapter's critical
 * section never yields.
 */
export type SaveFence = (collection: AccountCollection) => AccountCollection;
/**
 * A fenced write whose result equals the stored save changes nothing, so it keeps the revision (#1347 T2): a live client whose
 * own protected fields differ from the server's would otherwise bump the revision on every pass and give other devices a
 * conflict. Only with a fence; without one every write bumps as before.
 */
export const fencedNoChange = (fence: SaveFence | undefined, next: AccountCollection, stored: AccountCollection): boolean =>
  fence !== undefined && JSON.stringify(next) === JSON.stringify(stored);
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

/** Growth baselines of the stats documents of one stored collection, by document key. */
export type AccountBases = Record<string, GrowthBase>;

/** Baselines for the collection a write stores, or `implausible` when a stats document grew beyond the limits since its baseline (server time `now`; absolute first-write ceilings without one). Runs inside the write's own transaction. */
export function nextAccountBases(stored: AccountBases, next: AccountCollection, now: number): AccountBases {
  const out: AccountBases = {};
  for (const d of next) {
    if (!d.key.startsWith('stats:') || d.body === null) continue;
    const base = growthStep(stored[d.key] ?? null, decodeStats(JSON.stringify(d.body)), now);
    if (!base) throw new AccountSaveError('implausible');
    out[d.key] = base;
  }
  return out;
}

/** Baselines for a save the user adopts through `select`: only the absolute ceilings apply (an honest legacy save is never refused for what it holds). */
export function adoptAccountBases(next: AccountCollection, now: number): AccountBases {
  return nextAccountBases({}, next, now);
}
