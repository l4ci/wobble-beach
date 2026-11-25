import { getLang } from '../../i18n';
import { createAccountNudge } from '../account-nudge';
import { createAdminService } from '../admin-service';
import { accountApiOrigin, takeAccountLinks } from '../account-service';
import { bindIdentityConsumers, createIdentity } from '../identity';
import { startHeartbeat } from '../account-heartbeat';
import { attachReplayCloud } from '../replay-cloud';
import { createBoardEntry } from '../board-entry';
import { createLeaderboard, type LeaderboardService } from '../leaderboard';
import { createRating } from '../rating';
import type { RatingPorts } from '../../ui/contracts/online';
import { createTicketClient, type TicketClient } from '../online/match-ticket';
import { createSaveConflictGate } from '../save-conflict-gate';
import type { VisitGroup } from './visits';
import type { DestinationState } from '../navigation/wire';
import type { createUrlNavigation } from '../navigation/url-navigation';
import type { AppCore } from '../core';

export type AccountLinks = ReturnType<typeof takeAccountLinks>;

export interface AccountGroup {
  accountLinks: AccountLinks;
  identity: ReturnType<typeof createIdentity>;
  accountNudge: ReturnType<typeof createAccountNudge>;
  saveConflictGate: ReturnType<typeof createSaveConflictGate>;
  adminService: ReturnType<typeof createAdminService>;
  board: ReturnType<typeof createBoardEntry>;
  leaderboard: LeaderboardService;
  /** The own rating for the Ranked search (`GET /account/rating`). */
  rating: RatingPorts;
  account: { ready: boolean };
  /** The match ticket routes (#1329); null without an account API. */
  matchTickets: TicketClient | null;
}

interface AccountInputs {
  core: AppCore;
  visits: Pick<VisitGroup, 'visits'>;
  menuScreens: { mainMenu: { render(): void } };
  profileScreens: {
    profileScreen: { renderAccount(): void; renderBoard(): void; renderHead(): void };
    adminScreen: { render(): void };
    leaderboardScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    replays: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    saveConflict: { open(): void; close(): void; render(): void; isOpen(): boolean };
  };
}
interface AccountStartInputs {
  core: AppCore;
  mainMenu: { render(): void };
  dest: DestinationState;
  navigation: Pick<ReturnType<typeof createUrlNavigation>, 'resume'>;
}

/** Account area: the identity, its consumers (profile, admin, menu, replays, cloud), the sign-in nudge and the admin service. */
export function buildAccount(h: AccountInputs): AccountGroup {
  const { S, accountCloud, replayService, inIdleMenu } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const accountLinks = takeAccountLinks(location, history);
  const account = { ready: false };
  const http = { origin: accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin), fetch: ((...args) => fetch(...args)) as typeof fetch };
  const identity = createIdentity({
    ...http, language: getLang, token: accountLinks.login, deletionToken: accountLinks.deletion,
    cloud: accountCloud,
    onRegistered: () => h.visits.visits.registered(),
  });
  const board = createBoardEntry({
    origin: http.origin ?? '', fetch: http.fetch,   // without an API origin there is no account cloud, so scope() stays null and nothing is sent
    deviceToken: () => accountCloud?.deviceSecret() ?? null, session: () => identity.view.session,
    scope: () => accountCloud?.view.scope ?? null, profiles: () => S.profiles, active: () => S.profile,
    changed: () => h.profileScreens.profileScreen.renderBoard(),
  });
  h.core.boardHook.run = () => { void board.sync(); };
  const leaderboard = createLeaderboard({
    origin: http.origin, fetch: http.fetch,
    deviceToken: () => accountCloud?.deviceSecret() ?? null, session: () => identity.view.session,
    changed: () => {
      if (!h.profileScreens.leaderboardScreen.el.hidden) h.profileScreens.leaderboardScreen.render();
      h.profileScreens.profileScreen.renderHead();
    },
    pageHidden: () => document.hidden, onVisibilityChange: fn => document.addEventListener('visibilitychange', fn),
    setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: id => clearInterval(id),
  });
  const rating = createRating({ origin: http.origin, fetch: http.fetch, deviceToken: () => accountCloud?.deviceSecret() ?? null, session: () => identity.view.session });
  // An identity change while the leaderboard is open reads it again for the new account (or shows the sign-in hint).
  identity.subscribe(who => { leaderboard.connect(who); if (!h.profileScreens.leaderboardScreen.el.hidden) void leaderboard.refresh(); });
  // Reihenfolge: erst die Ansichten, dann die Reaktionen auf einen echten Identitätswechsel (Replays, dann Cloud).
  bindIdentityConsumers(identity, {
    profile: () => h.profileScreens.profileScreen.renderAccount(), admin: () => adminService.syncAuth(), menu: () => h.menuScreens.mainMenu.render(),
    replays: who => { replayService.connect(who); if (!h.profileScreens.replays.el.hidden) h.profileScreens.replays.render(); },
    cloud: who => accountCloud?.connect(who),
    // A sign-in without a reload (same scope) publishes here; sync() stays off until the collection is the account's.
    board: who => { board.connect(who); void board.sync(); },
  });
  const heartbeat = startHeartbeat({
    send: () => identity.heartbeat(), signedIn: () => !!identity.view.session, visible: () => !document.hidden,
    now: () => Date.now(), setInterval: (fn, ms) => setInterval(fn, ms),
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat.shown(); });
  attachReplayCloud(replayService, { ...http, deviceToken: () => accountCloud?.deviceSecret() ?? null });
  const accountNudge = createAccountNudge({
    settings: S, stats: () => S.profile ? S.stats[S.profile.id] : undefined,
    account: () => identity.view, ready: () => account.ready, now: () => new Date(), save: () => { void saveSettings(); },
  });
  // The popup mounts with the profile screens; the gate reads it lazily.
  const saveConflictGate = createSaveConflictGate({ conflict: () => accountCloud?.view.conflict ?? null, inMenu: inIdleMenu, popup: () => h.profileScreens.saveConflict });
  const adminService = createAdminService({
    ...http,
    account: () => identity.view, refreshAccount: () => identity.refresh(),
    changed: () => { h.menuScreens.mainMenu.render(); h.profileScreens.adminScreen.render(); },
  });
  const matchTickets = http.origin === null ? null : createTicketClient({
    origin: http.origin, fetch: http.fetch,
    auth: { identity: () => identity.view.session, deviceToken: () => accountCloud?.deviceSecret() ?? null },
  });
  return { accountLinks, identity, accountNudge, saveConflictGate, adminService, board, leaderboard, rating, account, matchTickets };
}

/** Resolves the account once at startup; a pending admin link waits for it. */
export async function startAccount(group: AccountGroup, h: AccountStartInputs): Promise<void> {
  const { accountCloud } = h.core.host;
  const { identity, account } = group;
  if (identity.view.pendingConfirmation || identity.view.pendingDeletion) await accountCloud?.hold();
  await identity.refresh();
  if (identity.view.status === 'error' || identity.view.status === 'unavailable' || identity.view.status === 'rate-limited' || identity.view.status === 'cloud-deleted') await accountCloud?.hold();
  await identity.settled();
  account.ready = true; h.mainMenu.render();
  void group.board.sync();
  if (h.dest.pendingAdmin) { const url = h.dest.pendingAdmin; h.dest.pendingAdmin = null; history.replaceState(history.state, '', url); h.navigation.resume(); }
}
