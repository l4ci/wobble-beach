import { createUrlNavigation } from './url-navigation';
import { holdUiSounds, releaseUiSounds } from '../../audio/ui-sounds';
import { createScreenRoutes } from './screen-routes';
import { wardrobeStartTab } from '../../ui/screens/inventory-model';
import { roomCodeForAddress, updateRoomAddress } from '../room-url';
import { closeParent } from '../close-parent';
import { bindReplayLinks } from '../replay-links';
import { takeAccountLinks } from '../account-service';
import { isSameRoom, leavesRoomOnNavigation } from '../match-phase';
import { onlineView } from '../../game/online-match';
import { mountNavigationLeave } from '../../ui/components/navigation-leave';
import { roomFromSearch, type OnlineStatusHandle } from '../../ui/screens/online-status';
import type { Session } from '../../game/state';
import type { Menu } from '../menu';
import { $, replay } from '../../ui/dom';
import { toast } from '../../ui/components/toast';
import { historyBackSelector } from '../../config/screens';
import { t } from '../../i18n';
import type { ReplayDoc } from '../../storage/replay-codec';
import type { AccountGroup, AccountLinks } from '../wire/account';
import type { ProfileScreens, MenuScreens } from '../wire/screens';
import type { MenuGroup } from '../wire/menu';
import type { MatchGroup } from '../wire/match';
import type { OnlineGroup } from '../wire/online';
import type { RoutingGroup } from '../wire/routing';
import type { UiContextGroup } from '../wire/ui-context';
import type { InputGroup } from '../wire/input';
import type { NavigationSource } from './url-navigation';
import type { AppCore } from '../core';

export type PendingDestination = { url: string; source: NavigationSource; returnToOrigin?: boolean };

/** Mutable link and navigation state shared by the destination rules and the online actions. */
export interface DestinationState {
  pendingDestination: PendingDestination | null;
  offeredRoom: string | null;
  pendingAdmin: string | null;
  discardRoomOnBack: boolean;
  pendingSharedReplay: ReplayDoc | null;
  resumedSource: NavigationSource | null;
  initialLinks: AccountLinks;
}

export interface NavigationGroup {
  routes: ReturnType<typeof createScreenRoutes>;
  confirmLeave: ReturnType<typeof mountNavigationLeave>;
  syncRoomAddress(): void;
  closePlayer(): void;
}

type NavigationInputs = { core: AppCore; dest: DestinationState } &
  Pick<AccountGroup, 'account' | 'adminService' | 'identity'> &
  Pick<ProfileScreens, 'adminScreen' | 'friendsScreen' | 'leaderboardScreen' | 'lazy' | 'news' | 'onboarding' | 'openReplay' | 'ownProfileScreen' | 'playerScreen' | 'profileScreen' | 'settingsScreen' | 'statsScreen' | 'questScreen'> &
  Pick<MenuScreens, 'mainMenu' | 'modeSelect' | 'onlineLobby' | 'onlineStatus'> &
  Pick<MenuGroup, 'menu'> &
  Pick<MatchGroup, 'navigation' | 'navigationSlot' | 'session'> &
  Pick<OnlineGroup, 'online'> &
  Pick<RoutingGroup, 'replayLinksSlot' | 'router' | 'screenHandles' | 'screenNav' | 'screenLeave'> &
  Pick<UiContextGroup, 'setLanguage' | 'uiCtx'> &
  Pick<InputGroup, 'settingsUi'>;
type NavigationContext = NavigationInputs & NavigationGroup;

export function createDestinationState(initialLinks: AccountLinks): DestinationState {
  return { pendingDestination: null, offeredRoom: null, pendingAdmin: null, discardRoomOnBack: false, pendingSharedReplay: null, resumedSource: null, initialLinks };
}

/** Navigation area: screen routes, the deferred link destination rules and the URL navigation they plug into. */
export function buildNavigation(h: NavigationInputs): NavigationGroup {
  const { S } = h.core.host;
  const routes = createRoutes(h);
  const confirmLeave = mountNavigationLeave(document.body);
  const syncRoomAddress = () => {
    const { dest } = h;
    const pendingCode = dest.pendingDestination ? roomFromSearch(new URL(dest.pendingDestination.url).search) : dest.offeredRoom;
    const changed = updateRoomAddress(location, history, roomCodeForAddress(onlineView(S).conn) ?? pendingCode);
    // A return home can render before the online leave callback clears the room query.
    if (changed && h.router.visible() === 'm-step1') h.mainMenu.render();
  };
  const group: NavigationGroup = { routes, confirmLeave, syncRoomAddress, closePlayer: () => closePlayer(context) };
  const context = { ...h, ...group };
  h.navigationSlot.bind(createUrlNavigation({
    location, history, language: lang => h.setLanguage.applyFromUrl(lang),
    route: () => h.dest.pendingAdmin ? '/admin' : context.routes.route(), apply: (url, source) => applyDestination(context, url, source), beforeIntake: (url, source) => beforeIntake(context, url, source), identity: () => S.matchIdentity,
    requiresLeave: context.routes.requiresLeave, pause: () => h.session.pauseGame('menu'), traverse: holdUiSounds,
    confirmLeave: resolve => context.confirmLeave(leave => { if (!leave) h.dest.pendingSharedReplay = null; resolve(leave); }),
    leave: () => { h.dest.pendingDestination = null; h.dest.offeredRoom = null; h.uiCtx.actions.online.leave(); h.session.toMainMenu(); },
  }));
  return group;
}

function createRoutes(h: NavigationInputs): ReturnType<typeof createScreenRoutes> {
  const { S } = h.core.host;
  const { router, menu } = h;
  return createScreenRoutes({
    session: S, router, menu, profile: h.profileScreen, stats: h.statsScreen, leave: h.screenLeave, settings: h.settingsScreen, settingsUi: h.settingsUi,
    selectMode: mode => h.modeSelect.select(mode, false),
    screenHandles: h.screenHandles, homeTitle: () => h.uiCtx.home.title(),
    replayScreen: (id, returning) => replay($(id), returning),
    whenMounted: (id, run) => h.lazy.when(id, run),
    onlineStatus: h.onlineStatus,
    openQuests: from => h.questScreen.open(from, $(from === 'pause' ? 'p-quests' : 'm-quests')),
    focusQuests: from => $(from === 'pause' ? 'p-quests' : 'm-quests').focus(),
    openInventory: h.screenNav.openInventory, openWardrobe: h.screenNav.openWardrobe,
    wardrobeStartTab: () => wardrobeStartTab(h.uiCtx.query.itemSeasons?.() ?? []),
    openReplays: h.screenNav.openReplays,
    openAdmin: () => h.adminScreen.show(), openLeaderboard: from => h.leaderboardScreen.show(from), leaderboardFrom: () => h.leaderboardScreen.from(),
    accountEnabled: () => h.identity.view.enabled, adminAllowed: () => h.adminService.view.allowed,
    notice: text => toast(text), pause: () => h.session.pauseGame('menu'),
    focusPauseStats: () => $('p-stats').focus(),
    entryIdentity: () => history.state?.wbNav?.identity,
    news: { current: () => h.news.current(), open: id => { h.news.open(id); } },
    player: { current: () => h.playerScreen.current(), open: id => { h.playerScreen.open(id); } },
    ownProfile: { open: () => { h.ownProfileScreen.open(); } },
    friends: { open: () => { h.friendsScreen.open(); } }, signedIn: () => !!h.identity.view.session,
  });
}

function resumeDestination(h: NavigationContext): boolean {
  const { S } = h.core.host;
  const { dest } = h;
  if (!dest.pendingDestination) return false;
  if (!S.profile) {
    if (h.replayLinksSlot.ref()) { dest.pendingDestination = null; return true; }
    h.menu.openMenu('start'); h.session.announce(); return true;
  }
  const pending = dest.pendingDestination;
  dest.pendingDestination = null; dest.resumedSource = pending.source;
  // A link the player came through (a room, a screen route) replaces the new player's first match (#2160); a plain start
  // records its own home address here too, and keeps it.
  const link = new URL(pending.url);
  if (roomFromSearch(link.search) !== null || !['', '#', '#/'].includes(link.hash)) S.firstMatch = null;
  history.replaceState(history.state, '', pending.url);
  h.navigation.resume();
  return true;
}

const profileCloseInputs = (h: NavigationContext) => ({ pendingDestination: !!h.dest.pendingDestination, hasProfile: !!h.core.host.S.profile, settingsTarget: !!h.settingsScreen.target() });

/** Close rules shared by both profile tabs: a deferred link destination, onboarding, Settings, then the profile's opener. */
function closePlayer(h: NavigationContext): void {
  const { profileCloseTarget } = h.core.profiles;
  const { profileScreen } = h;
  switch (profileCloseTarget(profileCloseInputs(h))) {
    case 'destination': profileScreen.leave(); resumeDestination(h); return;
    case 'onboarding': profileScreen.leave(); h.router.show('m-onboard'); h.onboarding.render(); return;
    case 'settings': profileScreen.leave(); h.settingsUi.backFromPlayer(); return;
    case 'opener': profileScreen.close();
  }
}

function beforeIntake(h: NavigationContext, url: URL, source: NavigationSource): boolean {
  const { S, accountCloud } = h.core.host;
  const { accountLinkShowsSettings } = h.core.profiles;
  const { dest, identity, replayLinksSlot } = h;
  const replayLinks = replayLinksSlot.ref;
  if (dest.discardRoomOnBack) { dest.discardRoomOnBack = false; updateRoomAddress(location, history, null); }
  const incoming = takeAccountLinks(location, history);
  const links = source === 'initial' ? dest.initialLinks : incoming;
  dest.initialLinks = { login: null, deletion: null, hint: null };
  url.href = location.href;
  if ((links.login || links.deletion) && identity.view.enabled) {
    h.confirmLeave.cancel(); dest.pendingSharedReplay = null;
    replayLinks.cancel(); replayLinks.capture(); url.href = location.href;
    // Retain only the sanitized destination; credentials remain inside AccountService.
    const next = new URL(url);
    // A hash-only email link retains the current connection's room query.
    // That code describes its origin; a different code remains an invitation.
    const code = roomFromSearch(next.search);
    const invitation = code !== null && code !== roomCodeForAddress(onlineView(S).conn);
    const returnToOrigin = source === 'history' && !next.hash.startsWith('#/') && !invitation;
    if (!next.hash.startsWith('#/')) next.hash = invitation ? '/play/online' : source === 'initial' ? '' : h.routes.route();
    dest.pendingDestination ??= { url: next.href, source, returnToOrigin };
    void accountCloud?.hold();
    if (incoming.login) identity.receiveToken(incoming.login, incoming.hint);
    if (incoming.deletion) identity.receiveDeletionToken(incoming.deletion);
    if (accountLinkShowsSettings()) h.settingsUi.showSettings();
    h.menu.showContainer();
    // An open profile keeps its opener; the Account tab reads the session either way.
    if (h.router.visible() === 'm-profile') h.profileScreen.reopen('account'); else h.profileScreen.show('step1', 'account');
    return false;
  }
  if ((source === 'initial' && replayLinks()) || replayLinks.intake()) { h.confirmLeave.cancel(); return false; }
  if (dest.pendingSharedReplay && url.hash === '#/replays/view') return true;
  if (url.hash === '#/admin' && !roomFromSearch(url.search) && !h.account.ready && identity.view.enabled) {
    dest.pendingAdmin = url.href; return false;
  }
  // Without a profile every destination, the Account tab included, waits for the onboarding.
  if (!S.profile && url.hash !== '#/onboarding') dest.pendingDestination = { url: url.href, source };
  return true;
}

function applyDestination(h: NavigationContext, url: URL, intakeSource: NavigationSource): void {
  const { S } = h.core.host;
  const { dest, routes } = h;
  h.replayLinksSlot.ref.cancel(true);
  if (dest.pendingSharedReplay && url.hash === '#/replays/view') {
    const doc = dest.pendingSharedReplay; dest.pendingSharedReplay = null;
    dest.offeredRoom = null; dest.pendingDestination = null; h.online.service?.leave();
    updateRoomAddress(location, history, null); h.session.toMainMenu(); h.openReplay(doc); return;
  }
  dest.pendingSharedReplay = null;
  const source = dest.resumedSource ?? intakeSource;
  dest.resumedSource = null;
  if (!S.profile) { routes.apply(url, source); return; }
  const code = roomFromSearch(url.search), conn = onlineView(S).conn;
  const sameRoom = isSameRoom(code, conn);
  if (code && source === 'initial' && !sameRoom) {
    joinRoomLink({ dest, onlineStatus: h.onlineStatus, join: h.uiCtx.actions.online.join }, code);
    return;
  }
  const path = url.hash.replace(/^#/, '');
  // Leaving a pre-match room closes its connection; Settings retains the room origin.
  if (leavesRoomOnNavigation(conn, !!S.online.runner, path, sameRoom, h.router.visible())) {
    dest.offeredRoom = null; h.uiCtx.actions.online.leave();
  }
  if (code && !sameRoom && (!path || /^\/(play\/online|match\/online)(?:\/|$)/.test(path))) {
    dest.offeredRoom = code;
    const lobby = new URL(url); lobby.hash = '/play/online'; routes.apply(lobby, source);
    ($('ol-code') as HTMLInputElement).value = code; h.onlineLobby.render();
    return;
  }
  if (code && !sameRoom) updateRoomAddress(location, history, null);
  if (sameRoom && (path === '/play/online' || !path)) {
    const status = new URL(url); status.hash = '/play/online/status'; routes.apply(status, source); return;
  }
  if (url.searchParams.has('room') && !code) {
    updateRoomAddress(location, history, null);
    const lobby = new URL(url); lobby.hash = '/play/online'; routes.apply(lobby, source);
    toast(t('screens.navigation.unavailable')); return;
  }
  routes.apply(url, source);
  if (!code && dest.offeredRoom) dest.offeredRoom = null;
}

/** Browser events that feed the URL navigation, plus the shared replay links. */
export function bindNavigationEvents(h: NavigationContext): void {
  const { S } = h.core.host;
  const { dest, navigation } = h;
  h.profileScreen.onTabChange = () => navigation.schedule();
  h.statsScreen.onTabChange = () => navigation.schedule();
  // Browser back or forward drops a live start that waits for its ticket (#1540): the screen it leads to is the one that stays.
  addEventListener('popstate', () => { h.session.cancelStart(); navigation.intake(); releaseUiSounds(); });
  addEventListener('hashchange', () => { h.session.cancelStart(); navigation.intake(); });
  const backButtons = historyBackSelector();
  document.addEventListener('click', event => onBackClick(h, event, backButtons), true);
  // A user destination chosen while authorization resolves supersedes the pending Admin entry.
  document.addEventListener('pointerdown', () => { dest.pendingAdmin = null; }, true);
  document.addEventListener('keydown', () => { dest.pendingAdmin = null; }, true);
  $('ol-code').addEventListener('input', () => { dest.offeredRoom = null; });
  $('ob-go').addEventListener('click', () => { if (S.profile) resumeDestination(h); });
  h.replayLinksSlot.bind(createReplayLinks(h));
}

function onBackClick(h: NavigationContext, event: MouseEvent, backButtons: string): void {
  const { S } = h.core.host;
  const { profileClosesToMenuOpener } = h.core.profiles;
  const { dest, navigation } = h;
  const button = (event.target as Element).closest?.(backButtons) as HTMLElement | null;
  if (!button || navigation.applying) return;
  event.preventDefault(); event.stopImmediatePropagation();
  if (button.id === 'pf-back' && dest.pendingDestination) {
    // A consumed same-tab token added an entry over the existing origin.
    // Return through that entry instead of replacing the Account tab with a duplicate Settings URL.
    if (dest.pendingDestination.returnToOrigin) { dest.pendingDestination = null; navigation.back(() => h.closePlayer()); }
    else h.closePlayer();
    return;
  }
  if (button.id === 'os-back') { dest.offeredRoom = null; dest.pendingDestination = null; dest.discardRoomOnBack = true; h.uiCtx.actions.online.leave(); updateRoomAddress(location, history, null); }
  // Stats Close leaves the whole overlay: it returns to the entry it was opened from (profile or home), not to a sibling tab chip.
  const parent = closeParent({ button: button.id, statsFrom: h.statsScreen.from(), profileFrom: h.profileScreen.from(), leaderboardFrom: h.leaderboardScreen.from(), matchSetupRoute: `/play/${S.mode === '2p' ? 'local' : S.mode}`, pauseRoute: `/match/${S.mode === '2p' ? 'local' : S.mode}/pause`,
    profileClosesToOpener: profileClosesToMenuOpener(profileCloseInputs(h)) });
  navigation.back(() => { dest.discardRoomOnBack = false; button.click(); }, parent);
}

/** A room link on first load joins from the lobby's side: Back without a history entry lands in the lobby (#1666). */
export function joinRoomLink(d: { dest: Pick<DestinationState, 'offeredRoom'>; onlineStatus: Pick<OnlineStatusHandle, 'open'>; join(code: string, viaLink: boolean): void }, code: string): void {
  d.dest.offeredRoom = null;
  d.onlineStatus.open('lobby'); d.join(code, true);
}

/** Where a shared-replay link hands back: the pause menu before a live departure, the board over a search in progress (`resume`: its origin stays), else the start menu. */
export function showAfterReplayLink(d: { session: Session; leaves: boolean; menu: Pick<Menu, 'openMenu' | 'showContainer'>; onlineStatus: Pick<OnlineStatusHandle, 'open'> }): void {
  if (d.leaves) d.menu.openMenu('pause');
  else if (onlineView(d.session).conn.phase !== 'idle' && !d.session.online.runner) { d.menu.showContainer(); d.onlineStatus.open('resume'); }
  else d.menu.openMenu('start');
}

function createReplayLinks(h: NavigationContext): ReturnType<typeof bindReplayLinks> {
  const { S, replayService } = h.core.host;
  const destination = (): URL => { const url = new URL(location.href); url.hash = '/replays/view'; return url; };
  return bindReplayLinks({
    page: location, history, openShared: token => replayService.openShared(token),
    prepare: () => { if (h.routes.requiresLeave(destination())) h.session.pauseGame('menu'); },
    open: doc => {
      // The viewer module comes first (#1878): the transaction that opens it must find it mounted, or the history entry
      // is written before the viewer is on show.
      h.lazy.when('m-replay-viewer', () => {
        // The verified payload stays in memory; the usual history transaction guards a live departure.
        h.dest.pendingSharedReplay = doc;
        history.replaceState(history.state, '', destination()); h.navigation.intake();
      });
    },
    router: { show: () => showAfterReplayLink({ session: S, leaves: h.routes.requiresLeave(destination()), menu: h.menu, onlineStatus: h.onlineStatus }) },
    notify: key => toast(t(key)),
  });
}
