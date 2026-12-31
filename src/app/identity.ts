import type { Lang } from '../i18n/registry';
import type { AccountSession } from '../ui/contracts/account';
import type { AccountCloud } from './account-cloud';
import { createAccountService, type AccountService } from './account-service';
import type { AccountRequestsFor } from './account-request';

/** Who plays right now, as last announced: the signed-in account's session, or `null` for a guest (signed out included). */
export type IdentitySnapshot = AccountSession | null;
type Reaction = (identity: IdentitySnapshot) => void | Promise<void>;

interface IdentityDeps {
  /** The account adapter; null without an account API. */
  requests: AccountRequestsFor | null; token?: string | null; deletionToken?: string | null;
  /** The guest/account save cloud that holds the device secret and the local copy; `null` without a cloud. */
  cloud: AccountCloud | null;
  language?(): Lang;
  onRegistered?(): void;
  beforeSignOut?(): Promise<void>;
}
export interface Identity extends AccountService {
  /** Fires only when the identity really changed, never while a request is in flight or failed. Reactions run in subscription order. */
  subscribe(fn: Reaction): () => void;
  /** Fires on every change of the account view (status, busy, link state), before any identity reaction. */
  onChange(fn: () => void): () => void;
  /** Resolves when the reactions to the latest identity change have settled. */
  settled(): Promise<void>;
}

/**
 * The account lifecycle in one place: sign in, sign out, delete, device handover. The account service speaks to the
 * server; this module couples it to the cloud (device secret, sign-out and deletion fences) and owns the change
 * detection that tells every other consumer who plays.
 */
export function createIdentity(d: IdentityDeps): Identity {
  const { cloud } = d;
  const views = new Set<() => void>(), reactions = new Set<Reaction>();
  let key: string | undefined, settled: Promise<void> = Promise.resolve();
  const service = createAccountService({
    requests: d.requests, language: d.language, token: d.token, deletionToken: d.deletionToken, onRegistered: d.onRegistered, beforeSignOut: d.beforeSignOut,
    deviceToken: () => cloud?.deviceSecret() ?? null,
    wasSignedOut: () => { try { return !!cloud?.repo.cloudState().signedOut; } catch { return false; } },
    canSignOut: () => cloud?.canSignOut() ?? true,
    unsentChange: () => cloud?.unsentChange() ?? Promise.resolve(null),
    onSignedOut: async () => { await cloud?.signOut(); },
    beforeDelete: () => cloud?.prepareDeletion() ?? Promise.resolve(false),
    onCloudDeleted: async device => {
      if (!cloud) return false;
      if (device && device !== cloud.deviceSecret() && !cloud.repo.cloudState().disabled) return false;
      return cloud.prepareDeletion();
    },
    changed: () => {
      for (const fn of views) fn();
      const v = service.view;
      // No announcement while the last session read got no answer (#2520): a sign-in step meanwhile (mail sent, a wrong code)
      // says nothing about who plays. A failed request that is no session read leaves the session as it was.
      if (v.busy || service.sessionRead().failed || v.status === 'error' || v.status === 'unavailable' || v.status === 'rate-limited') return;
      const next = v.session ? `${v.session.accountId}:${v.session.csrfToken}` : 'guest';
      if (next === key) return;
      key = next;
      settled = Promise.all([...reactions].map(fn => fn(v.session))).then(() => {});
    },
  });
  const add = <T>(set: Set<T>, fn: T): (() => void) => { set.add(fn); return () => { set.delete(fn); }; };
  // A code sign-in resolves once the cloud has reacted to the new identity, so a caller can read the save state right after.
  const submitCode = async (code: string): Promise<void> => { await service.submitCode(code); await settled; };
  return { ...service, submitCode, subscribe: fn => add(reactions, fn), onChange: fn => add(views, fn), settled: () => settled };
}

/**
 * Every consumer of identity changes. Views run on every account-view change; the reactions run on a real identity change
 * (sign-in, sign-out, account switch) in the order listed here.
 */
export interface IdentityConsumers {
  profile(): void; admin(): void; menu(): void;
  /** Before the cloud: the replays follow the new identity first. */
  replays: Reaction; cloud: Reaction;
  /** After the cloud: the board entry resets on a real identity change. */
  board: Reaction;
  leaderboard: Reaction; friends: Reaction;
  /** After friends/presence reset: discard prompts belonging to the previous account. */
  challenges?: Reaction;
  /** The server economy: its queue drains and the active profile is read. Absent without an account API. */
  economy?: Reaction;
  /** A sign-in drops an open invite offer; the invite list resets and reads again. */
  referralOffer: Reaction; referralUi: Reaction;
  /** Messages to a closed game follow the signed-in player (#3210). */
  push?: Reaction;
}

/**
 * The one place that subscribes to identity changes (shared by `wire()` and the lifecycle test). Order: views first, then
 * replays, cloud, board, leaderboard, friends, challenges, economy, referral offer, referral UI.
 */
export function bindIdentityConsumers(identity: Identity, c: IdentityConsumers): void {
  identity.onChange(c.profile);
  identity.onChange(c.admin);
  identity.onChange(c.menu);
  for (const fn of [c.replays, c.cloud, c.board, c.leaderboard, c.friends, c.challenges, c.economy, c.referralOffer, c.referralUi, c.push]) if (fn) identity.subscribe(fn);
}
