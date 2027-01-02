import { hasRankedModes } from '../../ui/components/profile-rank';
import { createUrlNavigation } from './url-navigation';
import { holdUiSounds, releaseUiSounds } from '../../audio/ui-sounds';
import { createScreenRoutes } from './screen-routes';
import { wardrobeStartTab } from '../../ui/screens/inventory-model';
import { roomCodeForAddress, updateRoomAddress } from '../room-url';
import { bindReplayLinks } from '../replay-links';
import { takeAccountLinks } from '../account-service';
import { onlineView } from '../../game/online-match';
import { mountNavigationLeave } from '../../ui/components/navigation-leave';
import type { OnlineStatusHandle } from '../../ui/screens/online-status';
import type { Session } from '../../game/state';
import type { Menu } from '../menu';
import { $, replay } from '../../ui/dom';
import { toast } from '../../ui/components/toast';
import { historyBackSelector, screenPath } from '../../config/screens';
import { newsIdFromPath } from '../../data/news';
import { t } from '../../i18n';
import type { AccountGroup } from '../wire/account';
import type { ProfileScreens, MenuScreens } from '../wire/screens';
import type { MenuGroup } from '../wire/menu';
import type { MatchGroup } from '../wire/match';
import type { OnlineGroup } from '../wire/online';
import type { RoutingGroup } from '../wire/routing';
import type { UiContextGroup } from '../wire/ui-context';
import type { InputGroup } from '../wire/input';
import { addressRoom, replayViewerUrl, type Destinations, type NavEffect, type NavEvent, type NavFacts, type PlaytestFrom } from './destinations';
import { cupAddress, cupInside } from '../wire/online-tournament';
import type { AppCore } from '../core';

export type { DestinationState, PendingDestination } from './destinations';

export interface NavigationGroup {
  routes: ReturnType<typeof createScreenRoutes>;
  confirmLeave: ReturnType<typeof mountNavigationLeave>;
  syncRoomAddress(): void;
  closePlayer(): void;
  /** The account is known: a held session-gated entry (Admin, Friends) opens. */
  resumeSession(failed?: boolean): void;
}

type NavigationInputs = { core: AppCore; dest: Destinations } &
  Pick<AccountGroup, 'account' | 'adminService' | 'identity'> &
  Pick<ProfileScreens, 'accountScreen' | 'adminScreen' | 'friendsScreen' | 'leaderboardScreen' | 'lazy' | 'newProfileScreen' | 'news' | 'onboarding' | 'openSharedReplay' | 'ownProfileScreen' | 'playerScreen' | 'profileScreen' | 'settingsScreen' | 'questScreen'> &
  Pick<MenuScreens, 'mainMenu' | 'modeSelect' | 'onlineLobby' | 'onlineStatus'> &
  Pick<MenuGroup, 'menu'> &
  Pick<MatchGroup, 'navigation' | 'navigationSlot' | 'openMatches' | 'session'> &
  Pick<OnlineGroup, 'online' | 'returns'> &
  Pick<RoutingGroup, 'replayLinksSlot' | 'router' | 'screenHandles' | 'screenNav' | 'screenLeave'> &
  Pick<UiContextGroup, 'setLanguage' | 'uiCtx'> &
  Pick<InputGroup, 'settingsUi'>;
type NavigationContext = NavigationInputs & NavigationGroup;

/** Navigation area: screen routes, the deferred link destination rules and the URL navigation they plug into. */
export function buildNavigation(h: NavigationInputs): NavigationGroup {
  const { S } = h.core.host;
  const routes = createRoutes(h);
  const confirmLeave = mountNavigationLeave(document.body);
  const syncRoomAddress = () => {
    const changed = updateRoomAddress(location, history, roomCodeForAddress(onlineView(S).conn) ?? addressRoom(h.dest.view));
    // A return home can render before the online leave callback clears the room query.
    if (changed && h.router.visible() === 'm-step1') h.mainMenu.render();
  };
  const group: NavigationGroup = { routes, confirmLeave, syncRoomAddress, closePlayer: () => { run(context, { kind: 'close-profile' }); }, resumeSession: (failed = false) => { run(context, { kind: 'account-ready', failed }); } };
  const context: NavigationContext = { ...h, ...group };
  h.navigationSlot.bind(createUrlNavigation({
    location, history, language: lang => h.setLanguage.applyFromUrl(lang),
    route: () => { const held = h.dest.view.pendingSession; return held ? new URL(held).hash.replace(/^#/, '') : context.routes.route(); },
    apply: (url, source) => { run(context, { kind: 'apply', url: url.href, source }); },
    beforeIntake: (_url, source) => {
      // The account tokens leave the address before any rule reads it; they reach the step as data only.
      const links = takeAccountLinks(location, history);
      return run(context, { kind: 'intake', url: location.href, source, links });
    },
    identity: () => S.matchIdentity,
    requiresLeave: context.routes.requiresLeave, pause: () => h.session.pauseGame('menu'), traverse: holdUiSounds,
    confirmLeave: resolve => context.confirmLeave(leave => { if (!leave) h.dest.dispatch({ kind: 'leave-declined' }); resolve(leave); }),
    leave: () => { h.dest.dispatch({ kind: 'leave-accepted' }, fx => { perform(context, fx); }); },
  }));
  return group;
}

function createRoutes(h: NavigationInputs): ReturnType<typeof createScreenRoutes> {
  const { S } = h.core.host;
  const { router, menu } = h;
  return createScreenRoutes({
    session: S, router, menu, profile: h.profileScreen, newProfile: { open: () => { h.newProfileScreen.open(); } }, account: h.accountScreen, leave: h.screenLeave, settings: h.settingsScreen, settingsUi: h.settingsUi,
    selectMode: mode => h.modeSelect.select(mode, false),
    openMatchHeld: () => h.openMatches.view() !== null,
    screenHandles: h.screenHandles, homeTitle: () => h.uiCtx.home.title(),
    replayScreen: (id, returning) => replay($(id), returning),
    whenMounted: (id, run) => h.lazy.when(id, run),
    onlineStatus: h.onlineStatus,
    openQuests: (from, tab, returning) => h.questScreen.open(from, $(from === 'pause' ? 'p-quests' : 'm-quests'), tab, returning),
    focusQuests: from => { h.questScreen.focusOpener($(from === 'pause' ? 'p-quests' : 'm-quests')); },
    openInventory: h.screenNav.openInventory, openWardrobe: h.screenNav.openWardrobe,
    wardrobeStartTab: () => wardrobeStartTab(h.uiCtx.query.itemSeasons?.() ?? []),
    openReplays: h.screenNav.openReplays, watching: () => h.uiCtx.live?.match != null,
    cup: { room: () => cupAddress(h.uiCtx.cup?.view()), list: () => { h.uiCtx.cup?.go('list'); }, join: room => { h.uiCtx.cup?.join(room); } },
    openAdmin: () => h.adminScreen.show(), openFeedback: from => h.uiCtx.actions.openFeedback(from), openLeaderboard: from => h.leaderboardScreen.show(from), leaderboardFrom: () => h.leaderboardScreen.from(),
    rankedModes: () => hasRankedModes(h.uiCtx.cloud?.leaderboard.view()),
    accountEnabled: () => h.identity.view.enabled, adminAllowed: () => h.adminService.view.allowed,
    notice: text => toast(text), pause: () => h.session.pauseGame('menu'),
    focusPauseStats: () => $('p-stats').focus(),
    entryIdentity: () => history.state?.wbNav?.identity,
    news: { current: () => h.news.current(), open: id => { h.news.open(id); } },
    player: { current: () => h.playerScreen.current(), open: id => { h.playerScreen.open(id); } },
    ownProfile: h.ownProfileScreen,
    friends: { open: tab => { h.friendsScreen.open(tab); } }, signedIn: () => !!h.identity.view.session,
  });
}

/** What opened the playtest, over the matches and searches started from it: a news post (#3082) or the PLAY panel (#3084). The home screen ends that trail. */
const playtestFrom = (h: NavigationContext): PlaytestFrom => {
  const from = h.navigation.previous(route => route === screenPath('m-step1') || route === screenPath('m-sub') || newsIdFromPath(route) !== null) ?? '';
  return from === screenPath('m-sub') ? 'panel' : newsIdFromPath(from);
};

/** The facts the destination step reads, once per event. */
function facts(h: NavigationContext): NavFacts {
  const { S } = h.core.host;
  return {
    href: location.href, hasProfile: !!S.profile, accountEnabled: h.identity.view.enabled, accountReady: h.account.ready, sessionUnknown: h.identity.sessionRead().failed,
    conn: onlineView(S).conn, bracketMatch: onlineView(S).conn.policy.bracket, cupInside: cupInside(h.uiCtx.cup?.view()), runnerLive: !!S.online.runner, visible: h.router.visible(), route: h.routes.route(),
    matchPhase: S.match.phase, attract: !!S.attract, mode: S.mode, settingsTarget: !!h.settingsScreen.target(),
    from: { ownProfile: h.ownProfileScreen.from(), profile: h.profileScreen.from(), leaderboard: h.leaderboardScreen.from(), playtest: playtestFrom(h) },
    initialReplay: h.replayLinksSlot.ref.waiting(),
  };
}

/** Steps the destination machine and runs its effects in list order; false means the intake was handled. */
function run(h: NavigationContext, e: NavEvent, button?: HTMLElement): boolean {
  return h.dest.dispatch(e, facts(h), fx => { perform(h, fx, button); });
}

function perform(h: NavigationContext, fx: NavEffect, button?: HTMLElement): void {
  const { S, accountCloud } = h.core.host;
  const replayLinks = h.replayLinksSlot.ref;
  switch (fx.do) {
    case 'route': h.routes.apply(new URL(fx.url), fx.source); return;
    case 'replace-address': history.replaceState(history.state, '', fx.url); return;
    case 'clear-room-address': updateRoomAddress(location, history, null); return;
    case 'resume': h.navigation.resume(); return;
    case 'intake': h.navigation.intake(); return;
    case 'cancel-leave': h.confirmLeave.cancel(); return;
    case 'hold-replay-links': replayLinks.cancel(); replayLinks.capture(); return;
    case 'cancel-replay-links': replayLinks.cancel(true); return;
    case 'open-replay-link': if (fx.from === 'initial') replayLinks(); else replayLinks.intake(); return;
    case 'hold-cloud': void accountCloud?.hold(); return;
    case 'receive-links':
      if (fx.links.login) h.identity.receiveToken(fx.links.login, fx.links.hint);
      if (fx.links.deletion) h.identity.receiveDeletionToken(fx.links.deletion);
      return;
    case 'show-settings': h.settingsUi.showSettings(); return;
    case 'show-account': h.menu.showContainer(); h.profileScreen.leave(); h.accountScreen.show(); return;
    case 'join-room':
      // The address of a closed page (#2964): the menu offers the way back into its match.
      if (h.returns.stored()?.includes(`"code":"${fx.code}"`)) { updateRoomAddress(location, history, null); return; }
      // A link that fails (full, not found) comes back to the code.
      offerCode(h, fx.code);
      joinRoomLink({ onlineStatus: h.onlineStatus, join: h.uiCtx.actions.online.join }, fx.code); return;
    case 'leave-room': h.uiCtx.actions.online.leave(); return;
    case 'drop-online-service': h.online.service?.leave(); return;
    case 'main-menu': h.session.toMainMenu(); return;
    case 'open-replay': h.openSharedReplay(fx.doc); return;
    case 'fill-room-code': offerCode(h, fx.code); return;
    case 'notice': toast(t(fx.key)); return;
    case 'drop-first-match': S.firstMatch = null; return;
    case 'show-start': h.menu.openMenu('start'); h.session.announce(); return;
    case 'leave-profile': h.profileScreen.leave(); h.uiCtx.home.title(); return;
    case 'show-onboarding': h.router.show('m-onboard'); h.onboarding.render(); return;
    case 'settings-back': h.settingsUi.backFromPlayer(); return;
    case 'close-profile': (h.router.visible() === 'm-account' ? h.accountScreen : h.profileScreen).close(); return;
    case 'history-back':
      // Dispatched, not `click()`: Escape, pad B and PLAY press the button with `click()`, and a second one inside it does nothing.
      h.navigation.back(fx.fallback === 'close-profile' ? () => h.closePlayer() : () => { h.dest.dispatch({ kind: 'back-fallback' }); button?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }, fx.parent);
      return;
    case 'forget-offer': h.dest.dispatch({ kind: 'offer-dropped' }); return;
  }
}

/** Browser events that feed the URL navigation, plus the shared replay links. */
export function bindNavigationEvents(h: NavigationContext): void {
  const { dest, navigation } = h;
  // Browser back or forward drops a live start that waits for its ticket (#1540): the screen it leads to is the one that stays.
  // A history step or a typed address is the player's choice too: it drops a held session-gated entry before its own intake.
  addEventListener('popstate', () => { dest.dispatch({ kind: 'user-acted' }); h.session.cancelStart(); navigation.intake(); releaseUiSounds(); });
  addEventListener('hashchange', () => { dest.dispatch({ kind: 'user-acted' }); h.session.cancelStart(); navigation.intake(); });
  const backButtons = historyBackSelector();
  document.addEventListener('click', event => onBackClick(h, event, backButtons), true);
  // A user destination chosen while the account resolves supersedes the held session-gated entry (pad presses: wire/input.ts).
  document.addEventListener('pointerdown', () => { dest.dispatch({ kind: 'user-acted' }); }, true);
  document.addEventListener('keydown', () => { dest.dispatch({ kind: 'user-acted' }); }, true);
  $('ol-code').addEventListener('input', () => { dest.dispatch({ kind: 'offer-dropped' }); });
  $('ob-go').addEventListener('click', () => { run(h, { kind: 'profile-ready' }); });
  // A later session read that answers after a failed boot read (#2520) resolves the held entry, once the identity reactions
  // settled as after startAccount. `settled` is set after the views run, so it is read a microtask later; the step ignores
  // the event while nothing is held, the account is not ready or the session is still unknown.
  h.identity.onChange(() => {
    if (!dest.view.pendingSession || h.identity.view.busy) return;
    void Promise.resolve().then(() => h.identity.settled()).then(
      () => { run(h, { kind: 'account-ready' }); },
      // Reactions that threw still resolve the held entry by what is known, as a start that threw does.
      () => { run(h, { kind: 'account-ready', failed: true }); });
  });
  h.replayLinksSlot.bind(createReplayLinks(h));
}

function onBackClick(h: NavigationContext, event: MouseEvent, backButtons: string): void {
  const button = (event.target as Element).closest?.(backButtons) as HTMLElement | null;
  if (!button || h.navigation.applying) return;
  event.preventDefault(); event.stopImmediatePropagation();
  run(h, { kind: 'back', button: button.id }, button);
}

/** The lobby's "Enter code" tab with this code in its field: where a room link arrives, and where a failed one returns. */
function offerCode(h: { onlineLobby: Pick<MenuScreens['onlineLobby'], 'showJoin' | 'render'> }, code: string): void {
  ($('ol-code') as HTMLInputElement).value = code; h.onlineLobby.showJoin(); h.onlineLobby.render();
}

/** A room link on first load joins from the lobby's side: Back without a history entry lands in the lobby (#1666). */
export function joinRoomLink(d: { onlineStatus: Pick<OnlineStatusHandle, 'open'>; join(code: string, viaLink: boolean): void }, code: string): void {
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
  const destination = (): URL => replayViewerUrl(location.href);
  return bindReplayLinks({
    page: location, history, openShared: token => replayService.openShared(token),
    prepare: () => { if (h.routes.requiresLeave(destination())) h.session.pauseGame('menu'); },
    open: doc => {
      // The viewer module comes first (#1878): the transaction that opens it must find it mounted, or the history entry
      // is written before the viewer is on show.
      h.lazy.when('m-replay-viewer', () => { run(h, { kind: 'shared-replay', doc }); });
    },
    router: { show: () => showAfterReplayLink({ session: S, leaves: h.routes.requiresLeave(destination()), menu: h.menu, onlineStatus: h.onlineStatus }) },
    notify: key => toast(t(key)),
  });
}
