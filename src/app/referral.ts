import { ROUTES, isReferralCode, type ReferralInvitationReply, type ReferralsReply } from '@wobble/shared/protocol';
import type { AccountRequests } from './account-request';
import type { ReferralOfferUi, ReferralOfferView } from '../ui/contracts/referral-offer';
import type { ReferralUi, ReferralView } from '../ui/contracts/referral';

/**
 * Invite friends (#1703), client side. An invite link `/?ref=<code>` is taken off the address at boot and kept locally until
 * the guest device has handed it to the server (`PUT /v4/referral/pending`); the server then owns it. Kept apart from the
 * match invite (`?room=`, `net/invite.ts`) on purpose: nothing here reads or writes `room`. The module holds all referral
 * logic of the app: the link and its intake, the account reads, the invite question (`createReferralOffer`) and the invite
 * tab's view with the reward toast (`createReferralUi`).
 */

/** The locally kept code of an invite link and when it was taken (the injected clock). */
export interface PendingReferral { code: string; at: number }
/** The string store the code is kept in (the local KeyValueStore); any call may throw. */
export interface ReferralKv { get(key: string): string | null; set(key: string, value: string): void; remove(key: string): void }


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
  api: Pick<AccountRequests, 'send'> | null;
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
  /** True while a valid code is kept locally (not yet handed to the server); false when the store throws. */
  pending(): boolean;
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
    pending: () => readPendingReferral(kv, key) !== null,
  };
}

export interface ReferralsDeps {
  /** The account adapter with session and device; null without an account API. */
  api: Pick<AccountRequests, 'send'> | null;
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
export async function readReferralInvitation(api: Pick<AccountRequests, 'send'> | null, code: string): Promise<ReferralInvitationReply | null> {
  if (!api) return null;
  try {
    const route = ROUTES.referralInvitation;
    const res = await api.send(route, { params: { code }, auth: { session: 'none', device: 'if-held' } });
    return res.kind === 'ok' && route.res(res.body) ? res.body : null;
  } catch {
    return null;
  }
}

export interface ReferralOfferDeps {
  /** The invite link's code taken off the address at boot; it lives in memory only until the player answers. */
  code: string | null;
  /** A code the intake already keeps (`pending`) wins, so the link asks nothing. */
  intake: Pick<ReferralIntake, 'capture' | 'flush' | 'pending'>;
  /** True while no account is signed in (`identity.view.session === null`). */
  guest(): boolean;
  /** The inviter's name and the gold (`readReferralInvitation`); null for an unknown code, offline or without an API. */
  read(code: string): Promise<ReferralInvitationReply | null>;
}

export interface ReferralOffer extends ReferralOfferUi {
  /** After the cloud start: flushes a kept code as before, then asks a guest about the link's code. Runs once. */
  start(): Promise<void>;
}

/**
 * Ask first (#1806): an invite link's code is stored (local storage, then the server) only after the player accepts. A
 * decline, no answer, a signed-in player, a code already kept or an unreadable invitation drop the code without a trace.
 */
export function createReferralOffer(deps: ReferralOfferDeps): ReferralOffer {
  let link = deps.code;
  let code: string | null = null;
  let offer: ReferralOfferView | null = null;
  const listeners = new Set<() => void>();
  const changed = (): void => { for (const fn of listeners) fn(); };
  function clear(): string | null {
    const was = code;
    code = null;
    if (offer) { offer = null; changed(); }
    return was;
  }
  return {
    get offer() { return offer; },
    async start() {
      const taken = link;
      link = null;
      const kept = deps.intake.pending();
      void deps.intake.flush();
      if (!taken || kept || !deps.guest()) return;
      const reply = await deps.read(taken);
      if (!reply || !deps.guest()) return;
      code = taken;
      offer = { name: reply.name, gold: reply.gold };
      changed();
    },
    accept() {
      const accepted = clear();
      if (!accepted) return;
      deps.intake.capture(accepted);
      void deps.intake.flush();
    },
    decline() { clear(); },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

/** `freshen` re-reads a reply older than this (#2524: the invited players on the empty Friends tab stay current within a session). */
export const REFERRALS_FRESH_MS = 5 * 60_000;
/** After a failed read `freshen` waits this long, so renders do not retry in a loop; Retry (`refresh`) reads at once. */
export const REFERRALS_RETRY_PAUSE_MS = 30_000;

export interface ReferralUiDeps {
  /** `createReferrals`: read the invitations, mark the paid ones seen. */
  referrals: { read(): Promise<ReferralsReply | null>; seen(): Promise<boolean> };
  /** The view changed: the open invite tab repaints. */
  changed(): void;
  /** The reward toast may show (#1703): not in Purist. */
  shown(): boolean;
  /** Shows the reward toast for `unseen` paid invitations. */
  reward(unseen: number): void;
  /** Milliseconds now, for the age of the last reply and the pause after a failed read. */
  now(): number;
}

export interface ReferralUiService extends ReferralUi {
  /** A signed-in visit: reads the invitations and, outside Purist, announces paid ones not seen yet and marks them seen. */
  visit(): Promise<void>;
  /** The account changed: the shown invitations go, and reads of the previous account are dropped. */
  reset(): void;
}

/**
 * Invite friends (#1703), app side: the invite tab's view and the reward toast at the next visit. In Purist the toast waits:
 * the payouts stay unseen, so the next visit outside Purist announces them.
 */
export function createReferralUi(d: ReferralUiDeps): ReferralUiService {
  let view: ReferralView = { status: 'loading', reply: null };
  let generation = 0, readAt = -Infinity, failedAt = -Infinity;
  /** The read in flight: every caller (Retry, a visit, `freshen`) shares it, so one moment costs one request. */
  let inflight: Promise<ReferralsReply | null | undefined> | null = null;
  const set = (next: ReferralView): void => { view = next; d.changed(); };
  /** One read; `undefined` when the account changed meanwhile (the reply belongs to the previous account). */
  function read(): Promise<ReferralsReply | null | undefined> {
    if (inflight) return inflight;
    const at = generation;
    const run = (async () => {
      const reply = await d.referrals.read();
      if (at !== generation) return undefined;
      if (reply) readAt = d.now(); else failedAt = d.now();
      set(reply ? { status: 'ready', reply } : { status: 'error', reply: view.reply });
      return reply;
    })();
    const clear = (): void => { if (inflight === run) inflight = null; };
    inflight = run;
    run.then(clear, clear);
    // Loading shows once the read is the one in flight: the repaint it triggers may ask for a read and must join this one.
    set({ status: 'loading', reply: view.reply });
    return run;
  }
  return {
    view: () => view,
    async refresh() { await read(); },
    async freshen() {
      const t = d.now();
      if (!inflight && view.reply && t - readAt < REFERRALS_FRESH_MS) return;
      if (!inflight && t - failedAt < REFERRALS_RETRY_PAUSE_MS) return;
      await read();
    },
    async visit() {
      const reply = await read();
      if (!reply || reply.unseen === 0 || !d.shown()) return;
      d.reward(reply.unseen);
      await d.referrals.seen();
    },
    reset() { generation++; inflight = null; readAt = failedAt = -Infinity; set({ status: 'loading', reply: null }); },
  };
}
