import { createAccountNudge } from '../account-nudge';
import { createAdminService } from '../admin-service';
import { accountApiOrigin, takeAccountLinks } from '../account-service';
import { bindIdentityConsumers, createIdentity } from '../identity';
import { startHeartbeat } from '../account-heartbeat';
import { attachReplayCloud } from '../replay-cloud';
import { saveSettings } from '../persistence';
import { createSaveConflictGate } from '../save-conflict-gate';
import { S, accountCloud, replayService, inIdleMenu } from '../host';
import type { Handles } from './handles';

/** Account area: the identity, its consumers (profile, admin, menu, replays, cloud), the sign-in nudge and the admin service. */
export function buildAccount(h: Handles): void {
  h.accountLinks = takeAccountLinks(location, history);
  h.account = { ready: false };
  const http = { origin: accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin), fetch: ((...args) => fetch(...args)) as typeof fetch };
  h.identity = createIdentity({
    ...http, token: h.accountLinks.login, deletionToken: h.accountLinks.deletion,
    cloud: accountCloud,
    onRegistered: () => h.visits.registered(),
  });
  // Reihenfolge: erst die Ansichten, dann die Reaktionen auf einen echten Identitätswechsel (Replays, dann Cloud).
  bindIdentityConsumers(h.identity, {
    profile: () => h.profileScreen.renderAccount(), admin: () => h.adminService.syncAuth(), menu: () => h.mainMenu.render(),
    replays: who => { replayService.connect(who); if (!h.replays.el.hidden) h.replays.render(); },
    cloud: who => accountCloud?.connect(who),
  });
  const heartbeat = startHeartbeat({
    send: () => h.identity.heartbeat(), signedIn: () => !!h.identity.view.session, visible: () => !document.hidden,
    now: () => Date.now(), setInterval: (fn, ms) => setInterval(fn, ms),
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat.shown(); });
  attachReplayCloud(replayService, { ...http, deviceToken: () => accountCloud?.deviceSecret() ?? null });
  h.accountNudge = createAccountNudge({
    settings: S, stats: () => S.profile ? S.stats[S.profile.id] : undefined,
    account: () => h.identity.view, ready: () => h.account.ready, now: () => new Date(), save: () => { void saveSettings(); },
  });
  // The popup mounts with the profile screens; the gate reads it lazily.
  h.saveConflictGate = createSaveConflictGate({ conflict: () => accountCloud?.view.conflict ?? null, inMenu: inIdleMenu, popup: () => h.saveConflict });
  h.adminService = createAdminService({
    ...http,
    account: () => h.identity.view, refreshAccount: () => h.identity.refresh(),
    changed: () => { h.mainMenu.render(); h.adminScreen.render(); },
  });
}

/** Resolves the account once at startup; a pending admin link waits for it. */
export async function startAccount(h: Handles): Promise<void> {
  const { identity } = h;
  if (identity.view.pendingConfirmation || identity.view.pendingDeletion) await accountCloud?.hold();
  await identity.refresh();
  if (identity.view.status === 'error' || identity.view.status === 'unavailable' || identity.view.status === 'rate-limited' || identity.view.status === 'cloud-deleted') await accountCloud?.hold();
  await identity.settled();
  h.account.ready = true; h.mainMenu.render();
  if (h.dest.pendingAdmin) { const url = h.dest.pendingAdmin; h.dest.pendingAdmin = null; history.replaceState(history.state, '', url); h.navigation.resume(); }
}
