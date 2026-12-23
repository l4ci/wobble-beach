import { exact, opt, unchecked, type Check } from './check';
import type { SyncDoc } from './sync';

/** Atomic, input-free account save. Client timestamps never decide account conflicts. */
export type AccountCollection = SyncDoc[];
export interface AccountSave { collection: AccountCollection; revision: number }
/**
 * Who owns the protected fields (#1347 T2): `live`, the server, which stored its own values of them; `shadow`, the client, as
 * before the cutover. Every write, select and read reply carries it, and every poll reply except `{ unchanged: true }`.
 */
export type SaveEconomy = 'live' | 'shadow';
export interface AccountSaveReply extends AccountSave { economy: SaveEconomy }
/**
 * The profile fields the server owns while the economy is live: `inventory` of `profile:<id>`, the rest of `stats:<id>`. A
 * save write stores the server's values of them, whatever the client sent. `careerStep` (#1725): the server's career step; only
 * the save choice of a kept local save (`select` with `local`) may raise it, a write never. The same selection can import
 * `firstWinGold`, the guest first-win receipt; later writes cannot create or remove it.
 */
export const PROTECTED_PROFILE_FIELDS = ['gold', 'xp', 'inventory', 'goldEarned', 'rewardStreak', 'rewardLevel', 'achClaims', 'careerStep', 'firstWinGold'] as const;
export type ProtectedProfileField = typeof PROTECTED_PROFILE_FIELDS[number];
export interface AccountSaveCandidates {
  account: AccountSave | null;
  device: AccountSave & { linked: boolean };
}
/** What a polling client already holds: the revisions (and link state) of its last full read. */
export interface AccountSaveKnown { account: number | null; device: number; linked: boolean }
/** Poll reply when the revisions match: no collections. */
export interface AccountSaveUnchanged { unchanged: true }
export type AccountSavePoll = AccountSaveCandidates | AccountSaveUnchanged;
/** The save that stays: the one on this device or the one in the account. The other one is deleted, never archived. */
export type AccountSaveChoice = 'local' | 'account';
export interface AccountSelection { local: AccountCollection; accountRevision: number; deviceRevision: number; choice: AccountSaveChoice }
export type AccountSaveErrorCode = 'conflict' | 'account-linked' | 'device-unlinked' | 'unauthorized' | 'invalid-choice' | 'implausible';

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
/** Structure only: the client normalizes the documents themselves (`normalizeCollection`) when it takes them over. */
export const isAccountSave = (v: unknown): v is AccountSave => obj(v) && Array.isArray(v.collection) && Number.isSafeInteger(v.revision) && (v.revision as number) >= 0
  && (v.economy === undefined || v.economy === 'live' || v.economy === 'shadow');
export const isAccountSaveCandidates = (v: unknown): v is AccountSaveCandidates =>
  obj(v) && (v.account === null || isAccountSave(v.account)) && isAccountSave(v.device) && typeof (v.device as { linked?: unknown }).linked === 'boolean'
  && (v.economy === undefined || v.economy === 'live' || v.economy === 'shadow');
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

/** The signed-in session: `GET /account` and `POST /account/confirm`. `email` is absent for accounts without one. */
export interface SessionReply { accountId: string; isAdmin: boolean; email?: unknown; csrfToken: string;
  /** True only on the sign-in reply that first activates the account; false on later sign-ins and retries, absent on session reads. */
  firstActivation?: boolean;
  /** ISO time of this account's previous visit; absent until a second visit began. Only the account itself gets it. */
  previousVisit?: string;
  /** Fixed random player number; only the account itself gets it. Absent with an older server. */
  tag?: number }
export const isSessionReply = (v: unknown): v is SessionReply =>
  obj(v) && typeof v.accountId === 'string' && v.accountId !== '' && typeof v.isAdmin === 'boolean' && typeof v.csrfToken === 'string' && v.csrfToken !== ''
  && (v.tag === undefined || (typeof v.tag === 'number' && Number.isInteger(v.tag) && v.tag > 0))
  && (v.firstActivation === undefined || typeof v.firstActivation === 'boolean')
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

/*
 * Request bodies of the account routes (#2475): only the keys, the routes check the values themselves and keep their own 400
 * replies. A body with an unlisted top-level key is refused before any side effect.
 */
/** `POST /account/login`. */
export const isAccountLoginRequest: Check<{ email: unknown; lang?: unknown }> = exact({ email: unchecked(), lang: opt(unchecked()) });
/** `POST /account/confirm`. */
export const isAccountConfirmRequest: Check<{ token: unknown }> = exact({ token: unchecked() });
/** `POST /account/login/code`. */
export const isAccountLoginCodeRequest: Check<{ code: unknown }> = exact({ code: unchecked() });
/** `POST /account/delete-link`; the route reads a missing body as `{}`. */
export const isAccountDeleteLinkRequest: Check<{ lang?: unknown }> = exact({ lang: opt(unchecked()) });
/** `POST /account/delete`. */
export const isAccountDeleteRequest: Check<{ token: unknown; confirm: unknown }> = exact({ token: unchecked(), confirm: unchecked() });
/** `POST /account/logout-others/code` (#2649). */
export const isAccountLogoutOthersCodeRequest: Check<{ lang?: unknown }> = exact({ lang: opt(unchecked()) });
/** `POST /account/logout-others` (#2649). */
export const isAccountLogoutOthersRequest: Check<{ code: unknown; confirm: unknown }> = exact({ code: unchecked(), confirm: unchecked() });
/** `PUT` of the account save. */
export const isAccountSaveWriteRequest: Check<{ collection: unknown; revision: unknown }> = exact({ collection: unchecked(), revision: unchecked() });
/**
 * `POST` of the save choice. `localBackups`: released client v0.13.0 sends it; the server takes the key and ignores its value,
 * so that client keeps working.
 */
export const isAccountSelectionRequest: Check<{ local: unknown; accountRevision: unknown; deviceRevision: unknown; choice: unknown; localBackups?: unknown }> =
  exact({ local: unchecked(), accountRevision: unchecked(), deviceRevision: unchecked(), choice: unchecked(), localBackups: opt(unchecked()) });
