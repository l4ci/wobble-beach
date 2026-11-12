import type { SyncDoc } from './sync';

/** Atomic, input-free account save. Client timestamps never decide account conflicts. */
export type AccountCollection = SyncDoc[];
export interface AccountSave { collection: AccountCollection; revision: number }
export interface AccountSaveCandidates {
  account: AccountSave | null;
  device: AccountSave & { linked: boolean };
}
/** What a polling client already holds: the revisions (and link state) of its last full read. */
export interface AccountSaveKnown { account: number | null; device: number; linked: boolean }
/** Poll reply when the revisions match: no collections. */
export interface AccountSaveUnchanged { unchanged: true }
export type AccountSavePoll = AccountSaveCandidates | AccountSaveUnchanged;
export type AccountSaveChoice = 'local' | 'device' | 'account';
export interface AccountSelection { local: AccountCollection; localBackups?: AccountCollection[]; accountRevision: number; deviceRevision: number; choice: AccountSaveChoice }
export interface AccountWrite { collection: AccountCollection; revision: number }
export interface AccountRestore { snapshotId: string; revision: number; local: AccountCollection }
export interface AccountSnapshot extends AccountSave { id: string; name: string }
export interface AccountSnapshotsReply { snapshots: AccountSnapshot[] }
export type AccountSaveErrorCode = 'conflict' | 'account-linked' | 'device-unlinked' | 'unauthorized' | 'not-found' | 'invalid-choice';

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
/** Structure only: the client normalizes the documents themselves (`normalizeCollection`) when it takes them over. */
export const isAccountSave = (v: unknown): v is AccountSave => obj(v) && Array.isArray(v.collection) && Number.isSafeInteger(v.revision) && (v.revision as number) >= 0;
export const isAccountSaveCandidates = (v: unknown): v is AccountSaveCandidates =>
  obj(v) && (v.account === null || isAccountSave(v.account)) && isAccountSave(v.device) && typeof (v.device as { linked?: unknown }).linked === 'boolean';
export const isAccountSavePoll = (v: unknown): v is AccountSavePoll => (obj(v) && v.unchanged === true) || isAccountSaveCandidates(v);
/** Query string of a poll: `account` is a revision or `none`, `linked` is 0 or 1. */
export const knownQuery = (k: AccountSaveKnown): string => `?account=${k.account ?? 'none'}&device=${k.device}&linked=${k.linked ? 1 : 0}`;
export function parseKnown(q: unknown): AccountSaveKnown | null {
  if (!obj(q)) return null;
  const rev = (v: unknown): number | null => typeof v === 'string' && /^[0-9]{1,15}$/.test(v) ? Number(v) : null;
  const account = q.account === 'none' ? null : rev(q.account), device = rev(q.device);
  if ((account === null && q.account !== 'none') || device === null || (q.linked !== '0' && q.linked !== '1')) return null;
  return { account, device, linked: q.linked === '1' };
}
export const isAccountSnapshotsReply = (v: unknown): v is AccountSnapshotsReply =>
  obj(v) && Array.isArray(v.snapshots) && v.snapshots.every(s => isAccountSave(s) && typeof (s as { id?: unknown }).id === 'string' && typeof (s as { name?: unknown }).name === 'string');

/** The signed-in session: `GET /account` and `POST /account/confirm`. `email` is absent for accounts without one. */
export interface SessionReply { accountId: string; isAdmin: boolean; email?: unknown; csrfToken: string;
  /** ISO time of this account's previous visit; absent until a second visit began. Only the account itself gets it. */
  previousVisit?: string }
export const isSessionReply = (v: unknown): v is SessionReply =>
  obj(v) && typeof v.accountId === 'string' && v.accountId !== '' && typeof v.isAdmin === 'boolean' && typeof v.csrfToken === 'string' && v.csrfToken !== ''
  && (v.previousVisit === undefined || (typeof v.previousVisit === 'string' && !Number.isNaN(Date.parse(v.previousVisit))));
/** How often a signed-in, visible page tells the server it is still in use (`POST /account/heartbeat`). The server writes at most once per this time. */
export const HEARTBEAT_INTERVAL_MS = 5 * 60_000;
/** Digits in the sign-in code that the login mail carries next to the link. */
export const LOGIN_CODE_LENGTH = 6;
/** Exactly the digits the server issues. */
export const isLoginCode = (v: unknown): v is string => typeof v === 'string' && v.length === LOGIN_CODE_LENGTH && /^[0-9]+$/.test(v);
/** A pasted or typed code as the digits it holds: spaces, dashes and line breaks between digits are dropped. `null` when it is not a whole code. */
export function normalizeLoginCode(raw: string): string | null {
  const digits = raw.replace(/[\s\-\u2010-\u2015\u2212]/g, '');
  return isLoginCode(digits) ? digits : null;
}
/** `POST /account/login` and `/account/delete-link` (202). */
export const isSentReply = (v: unknown): v is { status: 'sent' } => obj(v) && v.status === 'sent';
