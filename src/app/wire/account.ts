import { ROUTES } from '@wobble/shared/protocol';
import { BUILD_ID } from '../../config/build';
import type { UiContext } from '../../ui/context';
import { getLang, loadLateTexts, t } from '../../i18n';
import { createAccountNudge } from '../account-nudge';
import { createAdminService } from '../admin-service';
import { accountApiOrigin, takeAccountLinks } from '../account-service';
import { bindIdentityConsumers, createIdentity, type IdentityConsumers } from '../identity';
import { startHeartbeat } from '../account-heartbeat';
import { attachReplayCloud } from '../replay-cloud';
import { createBoardEntry } from '../board-entry';
import { createLeaderboard, type LeaderboardService } from '../leaderboard';
import { readPublicProfile } from '../public-profile';
import { createFriends, type FriendsService } from '../friends';
import { createPresence } from '../presence';
import { createPushGate, type PushGate } from '../push/gate';
import { takePushTap, type PushTap } from '../push/tap';
import { connectPresence } from '../../net/presence';
import { inMatch } from '../../game/in-match';
import type { PublicProfilesUi } from '../../ui/contracts/public-profile';
import { RATING_DEADLINE_MS, createRating, type RatingCache } from '../rating';
import { createTicketClient, type TicketClient } from '../online/match-ticket';
import { accountApi } from '../account-request';
import { ECONOMY_DEADLINE_MS, type EconomyService } from '../economy-service';
import type { ResultQueue } from '../result-queue';
import { createServerEconomy } from '../server-economy';
import { browserWake, noAnswer, retryIdentity } from '../identity-retry';
import { localStorageKv } from '../../storage/local-storage-repository';
import { KEYS } from '../../storage/keys';
import { createRankedModeMemory, type RankedModeMemory } from '../ranked-mode';
import { createReferralIntake, createReferralOffer, createReferralUi, createReferrals, readReferralInvitation, takeReferralLink, type ReferralIntake, type ReferralOffer, type ReferralUiService, type Referrals } from '../referral';
import { toast } from '../../ui/components/toast';
import { referralDate } from '../../ui/labels';
import { referralRewardToast } from '../../ui/components/referral-offer';
import { visibleFeatures } from '../../profile/features';
import { createSaveConflictGate } from '../save-conflict-gate';
import type { VisitGroup } from './visits';
import type { AppCore } from '../core';
import { createAchievementRewards } from '../achievement-rewards';
import { endUnpaid } from '../settlement';

/** A request id of the economy commands: a random UUID without its dashes (`[A-Za-z0-9_-]`, at most 64 characters). */
const newRequestId = (): string => crypto.randomUUID().replace(/[^A-Za-z0-9_-]/g, '');

export type AccountLinks = ReturnType<typeof takeAccountLinks>;

export interface AccountGroup {
  /** Apply a verified win and refresh visible career entry points. */
  careerWon(profileId: string, opponentId: string): void;
  accountLinks: AccountLinks;
  identity: ReturnType<typeof createIdentity>;
  accountNudge: ReturnType<typeof createAccountNudge>;
  saveConflictGate: ReturnType<typeof createSaveConflictGate>;
  adminService: ReturnType<typeof createAdminService>;
  board: ReturnType<typeof createBoardEntry>;
  leaderboard: LeaderboardService;
  /** The ranked mode this device played last (#2926). */
  rankedMode: RankedModeMemory;
  /** Public player profiles (#2325), read without an account. */
  publicProfiles: PublicProfilesUi;
  /** The signed-in account's friends and requests (#2326). */
  friends: FriendsService;
  /** The existing authenticated socket, also carrying friend challenges (#2328). */
  presence: ReturnType<typeof createPresence>;
  /** The own rating for the Ranked search (`GET /account/rating`). */
  rating: RatingCache;
  account: { ready: boolean };
  /** The match ticket routes (#1329); null without an account API. */
  matchTickets: TicketClient | null;
  /** The server's economy of the signed-in account (#1346); null without an account API. */
  economy: EconomyService | null;
  /** The profile the last identity change's economy visit read (#2531); null before one ran. */
  economyVisited(): string | null;
  achievementRewards?: UiContext['achievementRewards'];
  /** Finished matches whose log the server has not taken yet; null without an account API. */
  resultQueue: ResultQueue | null;
  /** The server refused a finished local match for good at its first send (#2788): the notice the queue gives; null without an account API. */
  resultRefused: ReturnType<typeof createServerEconomy>['refused'] | null;
  /** The accepted invite code (#1703), handed to the server at the start and whenever the browser is online again. */
  referralIntake: ReferralIntake;
  /** The question before an invite link's code is stored (#1806); its start runs after the cloud start. */
  referralOffer: ReferralOffer;
  /** The signed-in account's invite code and invited players; marking a payout seen re-reads the economy. */
  referrals: Referrals;
  /** The invites on the Friends screen and the reward toast at a signed-in visit (#1703). */
  referralUi: ReferralUiService;
  /** Messages to a closed game (#3210); null without an account API. */
  push: PushGate | null;
  /** The message that was tapped to open this page, taken from the address. */
  pushTap: PushTap | null;
}

interface AccountInputs {
  /** Reset the app-owned challenge UI through the one ordered identity lifecycle. */
  resetChallenges?(): void;
  /** Opens the settings on the Alerts tab (#3210). */
  openAlerts(): void;
  core: AppCore;
  visits: Pick<VisitGroup, 'visits'>;
  menuScreens: { mainMenu: { el: Pick<HTMLElement, 'hidden'>; render(): void }; modeSelect: { el: Pick<HTMLElement, 'hidden'>; render(): void }; onlineStatus?: { el: Pick<HTMLElement, 'hidden'>; render(): void } };
  profileScreens: {
    career: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    cupScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    profileScreen: { renderBoard(): void };
    accountScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void; show(): void };
    feedbackScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    ownProfileScreen: { readonly el: HTMLElement; render(): void };
    adminScreen: { render(): void };
    leaderboardScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    rankedChoice: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    friendsScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void; open(tab?: 'invite'): void };
    playerScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    replays: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    saveConflict: { open(): void; close(): void; render(): void; isOpen(): boolean };
    inventory: { el: Pick<HTMLElement, 'hidden'>; render(): void };
    questScreen: { el: Pick<HTMLElement, 'hidden'>; render(): void };
  };
}
interface AccountStartInputs {
  core: AppCore;
  mainMenu: { render(): void };
  /** Redraws the open screens that follow the account (Friends shows nothing until the first session read has answered, #2542). */
  rerenderVisible?(): void;
  /** Opens a session-gated entry (Admin, Friends) held until the account is known. */
  resumeSession(failed?: boolean): void;
}

/** Account area: the identity, its consumers (profile, admin, menu, replays, cloud), the sign-in nudge and the admin service. */
export function buildAccount(h: AccountInputs): AccountGroup {
  const { S, accountCloud, replayService, inIdleMenu } = h.core.host;
  const { saveSettings } = h.core.persistence;
  const accountLinks = takeAccountLinks(location, history);
  const pushTap = takePushTap(location, history);
  const account = { ready: false };
  // The one account request (#1435, #1505, #2207). Without an API origin there is no account API: the identity is unavailable
  // and every service gets no adapter, so nothing is sent.
  const requests = accountApi({ origin: accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin), fetch: (...args) => fetch(...args), build: BUILD_ID });
  const identity = createIdentity({
    requests, language: getLang, token: accountLinks.login, deletionToken: accountLinks.deletion,
    cloud: accountCloud,
    onRegistered: () => h.visits.visits.registered(),
    accountEnded: () => { localStorageKv().remove(KEYS.pushRoom); void push?.signOut(); },
  });
  // Signed in as the identity, with the device secret of the account cloud.
  const credentials = { identity: () => identity.view.session, deviceToken: () => accountCloud?.deviceSecret() ?? null };
  const api = requests?.(credentials) ?? null;
  const signedIn = (): boolean => !!identity.view.session;
  const push = api && createPushGate({
    signedIn,
    load: () => Promise.all([import('../push/service'), import('../push/device'), loadLateTexts()]).then(([m, device]) => m.createPushService({
      api, signedIn, device: device.browserPushDevice(), lang: getLang, kv: localStorageKv(),
      signIn: () => h.profileScreens.accountScreen.show(),
      openTab: () => h.openAlerts(),
      later: (fn, ms) => { setTimeout(fn, ms); },
    })),
  });
  // `?ref=` leaves the address before the navigation reads it. The code stays in memory until the guest accepts the offer
  // (#1806); only then is it kept locally until the guest device sends it.
  const referralIntake = createReferralIntake({ kv: localStorageKv(), key: KEYS.referral, api, now: () => Date.now() });
  const referralOffer = createReferralOffer({
    code: takeReferralLink(location, history), intake: referralIntake,
    guest: () => identity.view.session === null, read: code => readReferralInvitation(api, code),
  });
  if (typeof window !== 'undefined') window.addEventListener('online', () => { void referralIntake.flush(); accountCloud?.online(); });
  const careerWon = (profileId: string, opponentId: string): void => {
    if (!h.core.profiles.recordVerifiedCareerWin(profileId, opponentId)) return;
    for (const screen of [h.profileScreens.career, h.menuScreens.modeSelect, h.menuScreens.mainMenu]) {
      if (!screen.el.hidden) screen.render();
    }
  };
  /** The own card (#2325 T4) shows the board's share state, rank and rating: repaint it while it is on show. */
  const renderOwnCard = (): void => { if (!h.profileScreens.ownProfileScreen.el.hidden) h.profileScreens.ownProfileScreen.render(); };
  /** The Account window, and the sender a feedback form names (#3096). */
  const renderAccountScreen = (): void => { for (const screen of [h.profileScreens.accountScreen, h.profileScreens.feedbackScreen]) if (!screen.el.hidden) screen.render(); };
  const board = createBoardEntry({
    api, session: () => identity.view.session,
    scope: () => accountCloud?.view.scope ?? null, profiles: () => S.profiles, active: () => S.profile,
    // A first publish gives the account a presence (#2327).
    changed: () => {
      h.profileScreens.profileScreen.renderBoard(); renderAccountScreen(); renderOwnCard(); presence.update();
      if (!h.profileScreens.playerScreen.el.hidden) h.profileScreens.playerScreen.render();   // the own public profile names its visibility
      if (!h.profileScreens.leaderboardScreen.el.hidden) h.profileScreens.leaderboardScreen.render();   // its bar names a profile that is not public (#2882)
      if (!h.profileScreens.cupScreen.el.hidden) h.profileScreens.cupScreen.render();   // who can see a new tournament room (#2892)
    },
    countryLocked: at => toast(t('screens.profile.countryLocked', { date: referralDate(at) })),
  });
  h.core.boardHook.run = () => { void board.sync(); };
  const publicProfiles: PublicProfilesUi = { read: id => readPublicProfile(api, id) };
  const rankedMode = createRankedModeMemory(localStorageKv());
  const leaderboard = createLeaderboard({
    api, now: () => Date.now(), online: () => navigator.onLine !== false,
    country: () => S.profile?.country ?? 'XX', lastMode: () => rankedMode.last(),
    changed: () => {
      if (!h.profileScreens.leaderboardScreen.el.hidden) h.profileScreens.leaderboardScreen.render();
      if (!h.menuScreens.modeSelect.el.hidden) h.menuScreens.modeSelect.render();   // the Ranked button shows the same place
      if (!h.profileScreens.rankedChoice.el.hidden) h.profileScreens.rankedChoice.render();   // the places on the two tiles (#2926)
      renderOwnCard();
    },
    pageHidden: () => document.hidden, onVisibilityChange: fn => document.addEventListener('visibilitychange', fn),
    setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: id => clearInterval(id),
  });
  // The ranked search waits RATING_DEADLINE_MS for the rating.
  const rating = createRating({ api: requests?.(credentials, RATING_DEADLINE_MS) ?? null, session: () => identity.view.session });
  // Friends (#2326): the list, the requests and the home tile's mark. Until a live connection exists (#2327) the requests are read
  // when the list opens, on a home render (at most once a minute) and with every heartbeat.
  const friends = createFriends({
    api, signedIn: () => !!identity.view.session, now: () => Date.now(),
    requested: () => { void push?.offer('request'); },
    changed: () => {
      h.menuScreens.mainMenu.render(); renderAccountScreen();
      if (!h.profileScreens.friendsScreen.el.hidden) h.profileScreens.friendsScreen.render();
      if (h.menuScreens.onlineStatus?.el.hidden === false) h.menuScreens.onlineStatus.render();
      if (!h.profileScreens.cupScreen.el.hidden) h.profileScreens.cupScreen.render();
    },
  });
  // Presence (#2327): one socket while signed in and visible; friends' states and friends events arrive over it. The match
  // state of any mode is read once a second, so a start or an end reaches friends well within the 5 s of AC-1.
  const presence = createPresence({
    api, signedIn: () => !!identity.view.session, visible: () => !document.hidden, published: () => board.published(),
    open: () => connectPresence(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin) ?? ''}/presence`),
    friends, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => clearTimeout(id as ReturnType<typeof setTimeout>), random: Math.random,
    now: () => Date.now(), kv: localStorageKv(),
  });
  document.addEventListener('visibilitychange', () => presence.update());
  setInterval(() => presence.match(inMatch(h.core.host.app)), 1_000);
  const heartbeat = startHeartbeat({
    send: () => identity.heartbeat(), tick: () => { void friends.refresh({ background: true }); }, signedIn: () => !!identity.view.session, visible: () => !document.hidden,
    now: () => Date.now(), setInterval: (fn, ms) => setInterval(fn, ms),
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat.shown(); });
  attachReplayCloud(replayService, { requests, deviceToken: credentials.deviceToken });
  const accountNudge = createAccountNudge({
    settings: S, stats: () => S.profile ? S.stats[S.profile.id] : undefined,
    account: () => identity.view, ready: () => account.ready, now: () => new Date(), save: () => { void saveSettings(); },
  });
  // The popup mounts with the profile screens; the gate reads it lazily.
  const saveConflictGate = createSaveConflictGate({ conflict: () => accountCloud?.view.conflict ?? null, inMenu: inIdleMenu, popup: () => h.profileScreens.saveConflict });
  const adminService = createAdminService({
    api,
    account: () => identity.view, refreshAccount: () => identity.refresh(),
    changed: () => { h.menuScreens.mainMenu.render(); h.profileScreens.adminScreen.render(); },
  });
  const matchTickets = api && createTicketClient({ api });
  let achievementRewards: UiContext['achievementRewards'];
  let economy: EconomyService | null = null, resultQueue: ResultQueue | null = null, resultRefused: AccountGroup['resultRefused'] = null;
  let economyConsumer: IdentityConsumers['economy'];
  let economyVisited: string | null = null;
  if (requests && matchTickets) {
    const session = () => identity.view.session;
    // The numbers or the connection changed: every screen that shows them or disables a button for them repaints while open.
    const changed = (): void => {
      // Settlements and claims change server eligibility too. Ordinary menu redraws only reuse these tiers (#2440).
      if (S.profile) achievementRewards?.load(S.profile.id, 'reset');
      h.menuScreens.mainMenu.render(); h.core.profiles.refreshProfileButton();
      renderOwnCard();
      for (const screen of [h.profileScreens.inventory, h.profileScreens.questScreen]) if (!screen.el.hidden) screen.render();
      // The server's quests came with the read (#1549): the quest views repaint and a quest that turned claimable is told.
      if (S.profile) h.core.quests.questsServerChanged(S.profile.id);
    };
    // The economy's own adapter: a hung request counts as no connection after ECONOMY_DEADLINE_MS.
    const economyApi = requests(credentials, ECONOMY_DEADLINE_MS);
    // The menu badge and the achievements rows share these tiers (#1950); the screens repaint on a reply themselves.
    achievementRewards = createAchievementRewards({
      scope: () => session()?.accountId ?? null,
      mode: profileId => economy?.mode(profileId) ?? 'local',
      async read(profileId) {
        const accountId = session()?.accountId;
        const res = await economyApi.send(ROUTES.achievementRewards, { params: { profileId } });
        return accountId && session()?.accountId === accountId && res.kind === 'ok' && ROUTES.achievementRewards.res(res.body) && res.body.live ? res.body : null;
      },
    });
    // #2520: only a read that got no answer makes an account device `offline`; a pending first read leaves it as before.
    const answerless = noAnswer(identity);
    const { economy: svc, queue, refused } = createServerEconomy({
      kv: localStorageKv(), api: economyApi, client: matchTickets, session, unconfirmed: () => accountCloud?.view.scope != null && answerless(),
      online: () => typeof navigator === 'undefined' || navigator.onLine !== false, newRequestId,
      now: () => Date.now(), schedule: (ms, fn) => { setTimeout(fn, ms); },
      changed,
      notBooked: (ticketId, ids) => { endUnpaid(S, ticketId, side => { const p = h.core.profiles.profileAt(side); return !!p && ids.includes(p.id); }); toast(t('screens.menu.resultNotBooked')); },
      booked: (id, before, after) => h.core.profiles.announceBookedRarities(id, before, after),
      careerWon,
    });
    economy = svc; resultQueue = queue; resultRefused = refused;
    h.core.connectServer({ economy: svc, rewards: achievementRewards, queue });
    // A sign-in, a sign-out or an account switch: the queue of the new account drains and its economy is read. The session
    // resolves after the start's quest activation, so the visit of that activation is sent here (#1549).
    economyConsumer = () => { void queue.drain(); economyVisited = S.profile?.id ?? null; if (S.profile) void svc.visit(S.profile.id); };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => { void queue.drain(); if (S.profile) void svc.refresh(S.profile.id); changed(); });
      window.addEventListener('offline', changed);
    }
  }
  // A payout marked seen re-reads the active profile's economy, so the booked gold shows.
  const referrals = createReferrals({
    api,
    paid: () => { if (S.profile) void economy?.refresh(S.profile.id); },
  });
  // Every signed-in visit reads the invitations; a paid one not seen yet is announced once (not in Purist), and its toast opens the Friends screen.
  const shown = () => visibleFeatures(S).progression;
  const referralUi = createReferralUi({
    referrals, shown, now: () => Date.now(),
    changed: () => { if (!h.profileScreens.friendsScreen.el.hidden) h.profileScreens.friendsScreen.render(); },
    reward: unseen => toast(referralRewardToast(unseen, () => { if (inIdleMenu()) h.profileScreens.friendsScreen.open('invite'); }, shown)),
  });
  // Every reaction to a real identity change, in the one order bindIdentityConsumers documents.
  bindIdentityConsumers(identity, {
    profile: renderAccountScreen, admin: () => adminService.syncAuth(), menu: () => h.menuScreens.mainMenu.render(),
    replays: who => { replayService.connect(who); if (!h.profileScreens.replays.el.hidden) h.profileScreens.replays.render(); },
    cloud: who => accountCloud?.connect(who),
    // A sign-in without a reload (same scope) publishes here; sync() stays off until the collection is the account's.
    board: who => { board.connect(who); void board.sync(); },
    // An identity change while the leaderboard is open reads it again for the new account (or shows the sign-in hint).
    leaderboard: who => {
      leaderboard.connect(who);
      if (!h.profileScreens.leaderboardScreen.el.hidden) void leaderboard.refresh();
      if (!h.menuScreens.modeSelect.el.hidden) leaderboard.refreshPlace();   // an identity that settles while the Play menu shows
    },
    friends: () => { friends.connect(); presence.reset(); },
    challenges: h.resetChallenges,
    economy: economyConsumer,
    // A sign-in drops an open offer: an account takes no invite code.
    referralOffer: who => { if (who) referralOffer.decline(); },
    referralUi: who => { referralUi.reset(); if (who) void referralUi.visit(); },
    push: () => push?.identity(),
  });
  return { careerWon, accountLinks, identity, accountNudge, saveConflictGate, adminService, board, leaderboard, rankedMode, publicProfiles, friends, presence, rating, account, matchTickets, economy, economyVisited: () => economyVisited, resultQueue, resultRefused, achievementRewards, referralIntake, referralOffer, referrals, referralUi, push, pushTap };
}

/** Resolves the account once at startup; a held session-gated address (Admin, Friends) waits for it and resumes even when the read throws. */
export async function startAccount(group: AccountGroup, h: AccountStartInputs): Promise<void> {
  try { await resolveAccount(group, h); } catch (error) {
    // The lookup is over, answered or not: Friends must not wait for the latch for the rest of the session (a failed read shows its status).
    group.account.ready = true; h.rerenderVisible?.();
    h.resumeSession(true); throw error;
  }
  h.resumeSession();
}
async function resolveAccount(group: AccountGroup, h: AccountStartInputs): Promise<void> {
  const { accountCloud } = h.core.host;
  const { identity, account } = group;
  if (identity.view.pendingConfirmation || identity.view.pendingDeletion) await accountCloud?.hold();
  await identity.refresh();
  if (identity.view.status === 'error' || identity.view.status === 'unavailable' || identity.view.status === 'rate-limited' || identity.view.status === 'cloud-deleted') await accountCloud?.hold();
  // No answer about the session (#2520): read it again by itself; a later answer runs the normal identity change.
  retryIdentity({ identity, now: () => Date.now(), schedule: (ms, fn) => { const id = setTimeout(fn, ms); return () => { clearTimeout(id); }; }, wake: browserWake });
  await identity.settled();
  account.ready = true; h.mainMenu.render(); h.rerenderVisible?.();
  void group.board.sync();
  // The account is known: results left from an earlier visit go out. The identity change's visit (`economyConsumer`) read the
  // active profile's economy after its W01 visit; a second read of the same profile only duplicated it (#2531). The cloud
  // connect may have made another profile active meanwhile (an incoming collection, bootstrap.ts): that one is read here.
  void group.resultQueue?.drain();
  const active = h.core.host.S.profile;
  if (active && active.id !== group.economyVisited()) void group.economy?.refresh(active.id);
}
