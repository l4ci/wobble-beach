import { ROUTES, isReferralCode, routePath, type ReferralInvitationReply, type ReferralsReply } from '@wobble/shared/protocol';

/**
 * Invite friends (#1703), client side. An invite link `/?ref=<code>` is taken off the address at boot and kept locally until
 * the guest device has handed it to the server (`PUT /v4/referral/pending`); the server then owns it. Kept apart from the
 * match invite (`?room=`, `net/invite.ts`) on purpose: nothing here reads or writes `room`.
 */

/** The locally kept code of an invite link and when it was taken (the injected clock). */
export interface PendingReferral { code: string; at: number }
/** The string store the code is kept in (the local KeyValueStore); any call may throw. */
export interface ReferralKv { get(key: string): string | null; set(key: string, value: string): void; remove(key: string): void }

/** The account adapter's reply as this module reads it (a subset of `app/account-request.ts`'s `AccountReply`). */
export type ReferralReply =
  | { kind: 'ok'; status: number; body: unknown }
  | { kind: 'unauthorized' | 'failed'; status: number; body: unknown }
  | { kind: 'signed-out' };
type Need = 'required' | 'if-held' | 'none';
export interface ReferralSendOptions { body?: unknown; errorBody?: boolean; auth?: { session: Need; device: Need } }
/** The account adapter (`AccountRequests` fits): the device secret as Bearer, the session cookie and CSRF token. */
export interface ReferralApi { send(route: { method: string; path: string }, opts?: ReferralSendOptions): Promise<ReferralReply> }

/** How a flush ended: `sent` (204), `dropped` (the server refuses it for good), `kept` (try again later), `none` (no code kept). */
export type ReferralFlush = 'sent' | 'dropped' | 'kept' | 'none';

const PARAM = 'ref';

/**
 * Takes the invite code off the page address: removes every `ref` parameter through `replaceState` (history state, other
 * parameters and the hash stay) and returns the code when it is a valid one (case-insensitive), else null. An address
 * without `ref` is left alone.
 */
export function takeReferralLink(page: { href: string }, history: { state: unknown; replaceState(state: unknown, unused: string, url: string): void }): string | null {
  const url = new URL(page.href);
  if (!url.searchParams.has(PARAM)) return null;
  const code = url.searchParams.get(PARAM)?.toUpperCase() ?? '';
  url.searchParams.delete(PARAM);
  history.replaceState(history.state, '', url.href);
  return isReferralCode(code) ? code : null;
}

/** The kept code, or null when none, when it is unreadable or invalid, or when the store throws. */
export function readPendingReferral(kv: ReferralKv, key: string): PendingReferral | null {
  try {
    const raw = kv.get(key);
    if (raw === null) return null;
    const v = JSON.parse(raw) as Partial<PendingReferral> | null;
    return v && isReferralCode(v.code) && typeof v.at === 'number' && Number.isFinite(v.at) ? { code: v.code, at: v.at } : null;
  } catch { return null; }
}

export interface ReferralIntakeDeps {
  kv: ReferralKv;
  /** The one key the code is kept under (`KEYS.referral`). */
  key: string;
  /** Null without an account API: the code stays kept. */
  api: ReferralApi | null;
  now(): number;
}

export interface ReferralIntake {
  /** Keeps `code` unless a valid code is already kept (the first link wins locally); true when it was stored. Never throws. */
  capture(code: string | null): boolean;
  /**
   * Hands the kept code to the server with the device key alone. 204 drops it (the server keeps the first unexpired code);
   * 409 `not-a-guest` (the device is linked to an account) and 400 (a code the server refuses) drop it too; anything else
   * (no device key yet, network, 401, 429, 5xx) keeps it for the next boot or the next time the browser is online. One
   * flush at a time: a second call joins the running one.
   */
  flush(): Promise<ReferralFlush>;
}

export function createReferralIntake(deps: ReferralIntakeDeps): ReferralIntake {
  const { kv, key } = deps;
  let running: Promise<ReferralFlush> | null = null;
  /** Removes the kept code only while it is still `code`: a code kept meanwhile (another tab) stays for its own flush. */
  const drop = (code: string): void => {
    try { if (readPendingReferral(kv, key)?.code === code) kv.remove(key); } catch { /* kept: the next flush sends it again */ }
  };
  async function send(): Promise<ReferralFlush> {
    const pending = readPendingReferral(kv, key);
    if (!pending) return 'none';
    if (!deps.api) return 'kept';
    const res = await deps.api.send(ROUTES.referralPending, { body: { code: pending.code }, auth: { session: 'none', device: 'required' }, errorBody: true });
    if (res.kind === 'ok') { drop(pending.code); return 'sent'; }
    const notAGuest = res.kind === 'failed' && res.status === 409 && (res.body as { error?: unknown } | null | undefined)?.error === 'not-a-guest';
    if (notAGuest || (res.kind === 'failed' && res.status === 400)) { drop(pending.code); return 'dropped'; }
    return 'kept';
  }
  return {
    capture(code) {
      if (code === null || !isReferralCode(code)) return false;
      try {
        if (readPendingReferral(kv, key)) return false;
        kv.set(key, JSON.stringify({ code, at: deps.now() } satisfies PendingReferral));
        return true;
      } catch { return false; }
    },
    flush() {
      running ??= send().finally(() => { running = null; });
      return running;
    },
  };
}

export interface ReferralsDeps {
  /** The account adapter with session and device; null without an account API. */
  api: ReferralApi | null;
  /** A payout was marked seen: the caller re-reads the economy, so the booked gold shows. */
  paid(): void;
}

export interface Referrals {
  /** `GET /v4/account/referrals`: the account's code, link, unseen payouts and rows; null on any refusal, failure or invalid reply. */
  read(): Promise<ReferralsReply | null>;
  /** `POST /v4/account/referrals/seen`; true on success, which also calls `paid()`. */
  seen(): Promise<boolean>;
}

export function createReferrals(deps: ReferralsDeps): Referrals {
  return {
    async read() {
      if (!deps.api) return null;
      const res = await deps.api.send(ROUTES.accountReferrals);
      return res.kind === 'ok' && ROUTES.accountReferrals.res(res.body) ? res.body : null;
    },
    async seen() {
      if (!deps.api) return false;
      const res = await deps.api.send(ROUTES.accountReferralsSeen);
      if (res.kind !== 'ok') return false;
      deps.paid();
      return true;
    },
  };
}

/**
 * `GET /v4/referral/invitation/:code` (#1806): the inviter's name and the reward gold for the invite question, sent without
 * session and with the device key if one is held (the server answers 409 for a linked device or one that already holds a
 * code). Null without an API, on any refusal (409 included) or failure, or for an invalid reply; never throws.
 */
export async function readReferralInvitation(api: ReferralApi | null, code: string): Promise<ReferralInvitationReply | null> {
  if (!api) return null;
  try {
    const route = ROUTES.referralInvitation;
    const res = await api.send({ method: route.method, path: routePath(route.path, { code }) }, { auth: { session: 'none', device: 'if-held' } });
    return res.kind === 'ok' && route.res(res.body) ? res.body : null;
  } catch {
    return null;
  }
}
