import { createPerfOverlay, fpsOverlayCorner, fpsOverlayVisible } from './fps-overlay';
import { localStorageKv } from '../storage/local-storage-repository';
import type { FpsInfo } from '../game/loop';
import type { createMenu } from './menu';
import type { mountTournamentSetup } from '../ui/screens/tournament-setup';
import { buildAccount, startAccount } from './wire/account';
import { buildMatch } from './wire/match';
import { buildVisits } from './wire/visits';
import { buildLiveWatch } from './wire/live-watch';
import { buildOnline } from './wire/online';
import { buildOnlineTournament } from './wire/online-tournament';
import { buildRouting, type RoutingGroup } from './wire/routing';
import { buildUiContext } from './wire/ui-context';
import { buildLazyScreens, mountMenuScreens, mountProfileScreens, mountMatchScreens } from './wire/screens';
import { buildMenu } from './wire/menu';
import { buildInput } from './wire/input';
import { buildNavigation, bindNavigationEvents } from './navigation/wire';
import { createDestinations } from './navigation/destinations';
import { startScreens } from './navigation/start-screen';
import { late } from './late';
import type { MenuScreens, ProfileScreens, MatchScreens } from './wire/screens';
import type { MenuGroup } from './wire/menu';
import type { InputGroup } from './wire/input';
import type { OnlineGroup } from './wire/online';
import type { NavigationGroup } from './navigation/wire';
import type { AppCore } from './core';
import { wireAudio } from './audio-wiring';
import { onlineOpen } from './online-open';
import { onlineView } from '../game/online-match';
import { challengeBlocks, createChallenges, roomTaken, waitingRoom } from './challenges';
import { createTournamentInvites } from './tournament-invites';
import { dismissStack } from '../ui/dismiss-stack';
import { mountFriendChallenge } from '../ui/components/friend-challenge';
import type { mountTourOffer } from '../ui/components/tour-offer';
import { loadLateTexts } from '../i18n';
import { inMatch } from '../game/in-match';
import { screenMeta } from '../config/screens';
import { buildPush } from './wire/push';

/** What the bootstrap needs from the built game. */
export interface Wired {
  step(): void;
  draw(alpha?: number): void;
  menu: ReturnType<typeof createMenu>;
  tournamentSetup: ReturnType<typeof mountTournamentSetup>;
  /** `?room=CODE` in the address, if any: joins that waiting room, after the onboarding when there is no profile yet. */
  openRoomLink(): void;
  /** Boot: drops the open bot matches that did not read or that this build cannot rebuild (#2407); returns how many, so the player is told. */
  sweepOpenMatches(): { damaged: number; unusable: number };
  startAccount(): Promise<void>;
  /**
   * Hands a kept invite code to the server (#1703), then asks a guest about an invite link's code (#1806); after the cloud
   * start, so a first-visit guest has its device key.
   */
  sendReferral(): void;
  /** Publishes the account's public board entry when it changed (after an incoming collection replaced the profiles). */
  syncBoard(): void;
  refreshAccountViews(): void;
  prepareCollectionReload(): void;
  /** After each frame: the performance overlay, while its switch is on (#2967). */
  perfFrame(info: FpsInfo): void;
  /** Mounts the screens fetched on first open (#1878): at idle after the menu works, or before it in test builds. */
  /** Starts loading the late screens' code, mounting nothing (#1878). */
  warmScreens(): void;
  preloadScreens(): Promise<void>;
  /** The late screen the address opens at the start (a mail link, `#/settings`), if any: it is there before the start menu shows. */
  addressScreen(): Promise<void>;
}

/**
 * Assembles screens, input and game-loop callbacks. Construction only; behaviour lives in the modules wired here.
 * Each area returns its finished group. Only real back references to areas built later go through named slots.
 */
export function wire(core: AppCore): Wired {
  // Each slot is a real cycle: its group is built from the groups that already call it back (a callback's first use is later than its build).
  /** Screens mount from the UI context, which needs account, routing and match first; those call the screens back. */
  const menuScreensSlot = late<MenuScreens>('menu screens');
  const profileScreensSlot = late<ProfileScreens>('profile screens');
  const matchScreensSlot = late<MatchScreens>('match screens');
  /** The menu needs the mounted screens and routing; match, online, routing and the profile screens call it. */
  const menuSlot = late<MenuGroup>('menu');
  /** Input needs menu and screens; match and online start from its frame and API. */
  const inputSlot = late<InputGroup>('input and frame');
  /** Online needs the match group; the match group records an online result through it. */
  const onlineSlot = late<OnlineGroup>('online');
  /** Navigation reads every group; online and the profile screens ask it to navigate. */
  const navigationCallbacksSlot = late<NavigationGroup>('navigation callbacks');

  const visits = buildVisits({ core });
  let resetChallengeIdentity: (() => void) | undefined;
  let openAlerts: (() => void) | undefined;
  const account = buildAccount({
    core, visits, menuScreens: menuScreensSlot.ref, profileScreens: profileScreensSlot.ref,
    resetChallenges: () => resetChallengeIdentity?.(),
    openAlerts: () => openAlerts?.(),
  });
  const dest = createDestinations(account.accountLinks);
  const match = buildMatch({ core, visits, account, menu: menuSlot.ref, input: inputSlot.ref, online: onlineSlot.ref, screens: matchScreensSlot.ref, profileScreens: profileScreensSlot.ref, router: () => routing.router });
  const live = buildLiveWatch({ core, match, menu: menuSlot.ref, profileScreens: profileScreensSlot.ref, router: () => routing.router });
  const online = onlineSlot.bind(buildOnline({
    core, match, live, cup: () => cup, input: inputSlot.ref, menu: menuSlot.ref,
    matchScreens: matchScreensSlot.ref, menuScreens: menuScreensSlot.ref, profileScreens: profileScreensSlot.ref,
    navigation: navigationCallbacksSlot.ref, destination: { dest }, account, router: () => routing.router,
  }));
  const routing: RoutingGroup = buildRouting({
    core, match, live, menu: menuSlot.ref, menuScreens: menuScreensSlot.ref, profileScreens: profileScreensSlot.ref,
  });
  let challengePrompt: ReturnType<typeof mountFriendChallenge> | undefined;
  const challenges = createChallenges({
    friends: account.friends.view, signedIn: () => !!account.identity.view.session,
    // One dialog at a time: an open invitation to a tournament is answered first.
    visible: () => !document.hidden && !invites.offer(), inMatch: () => inMatch(core.host.app), now: () => Date.now(),
    send: message => account.presence.sendChallenge(message),
    // With messages (#3210) a friend whose game is closed can be invited too; the server says no when it cannot reach them.
    poll: account.friends.poll, level: () => core.host.S.level,
    room: () => waitingRoom(onlineView(core.host.S)), occupied: () => roomTaken(onlineView(core.host.S)),
    changed: () => {
      const closing = challenges.view().state === 'idle';
      // Capture the initiating row before its enabled state redraws; restore it after the closing redraw.
      if (!closing) challengePrompt?.render();
      if (profileScreensSlot.bound && !profileScreensSlot.ref.friendsScreen.el.hidden) profileScreensSlot.ref.friendsScreen.render();
      if (closing) challengePrompt?.render();
      if (menuScreensSlot.bound && !menuScreensSlot.ref.onlineStatus.el.hidden) menuScreensSlot.ref.onlineStatus.render();
    },
    start: room => {
      challenges.dismiss();
      online.onlineActions.challenge(room);
      menuSlot.ref.menu.showContainer();
      menuScreensSlot.ref.onlineStatus.open('lobby');
    },
  });
  const cup = buildOnlineTournament({ core, account, match, menu: menuSlot.ref, live, online: () => online, profileScreens: profileScreensSlot.ref, router: () => routing.router });
  let offerDialog: ReturnType<typeof mountTourOffer> | 'loading' | undefined;
  const invites = createTournamentInvites({
    friends: account.friends.view, poll: account.friends.poll, signedIn: () => !!account.identity.view.session,
    visible: () => !document.hidden, inMatch: () => inMatch(core.host.app), blocked: () => challengeBlocks(challenges.view()),
    // Not `menuOpen()`: that is also true for the bracket on one device, while #menu is hidden.
    now: () => Date.now(), menuOpen: () => !document.getElementById('menu')!.classList.contains('hidden'), 
    // Some native dialogs are no layer of the stack.
    layers: () => dismissStack.seen + document.querySelectorAll('dialog[open]').length,
    cup: cup.view, send: message => account.presence.sendInvite(message),
    join: room => { cup.join(room); cup.open(); },
    changed: () => {
      if (profileScreensSlot.bound && !profileScreensSlot.ref.cupScreen.el.hidden) profileScreensSlot.ref.cupScreen.render();
      if (offerDialog === 'loading') return;
      if (offerDialog) { offerDialog.render(); return; }
      if (!invites.offer()) return;
      // The first offer loads its dialog and the texts of the tournament.
      offerDialog = 'loading';
      Promise.all([import('../ui/components/tour-offer'), loadLateTexts()]).then(([m]) => { offerDialog = m.mountTourOffer(document.getElementById('menu')!, invites); },
        () => { offerDialog = undefined; invites.reset(); });
    },
  });
  let push: ReturnType<typeof buildPush> | undefined;
  account.presence.subscribe({
    challenge: challenges.receive, invite: invites.receive, watchPass: live.identify,
    connected: ready => { challenges.connected(ready); invites.connected(ready); push?.connected(ready); },
  });
  resetChallengeIdentity = () => { challenges.reset(); invites.reset(); };
  const perf = createPerfOverlay({
    app: core.host.app, kv: localStorageKv(), link: () => online.online.service,
    visible: () => fpsOverlayVisible(menuSlot.ref.menu.menuOpen(), routing.router.visible()),
    line: {
      corner: () => fpsOverlayCorner(menuSlot.ref.menu.menuOpen(), routing.router.visible()),
      limit: () => matchScreensSlot.ref.perfLine.limit(), moved: bottom => matchScreensSlot.ref.perfLine.moved(bottom),
    },
  });
  const context = buildUiContext({
    challenges, live, cup, invites, perf,
    core, account, match, online, routing, navigation: match, destination: { dest }, menu: menuSlot.ref,
    menuScreens: menuScreensSlot.ref, profileScreens: profileScreensSlot.ref,
    input: inputSlot.ref,
  });
  const lazy = buildLazyScreens({ routing });
  const menuScreens = menuScreensSlot.bind(mountMenuScreens({ core, context, match, routing, lazy }));
  const profileScreens = profileScreensSlot.bind(mountProfileScreens({
    core, context, router: routing.router, lazy, account, menuScreens, match,
    menu: menuSlot.ref, navigation: navigationCallbacksSlot.ref,
  }));
  const matchScreens = matchScreensSlot.bind(mountMatchScreens({ core, context, lazy, input: inputSlot.ref }));
  const menu = menuSlot.bind(buildMenu({
    core, routing, account, match, menuScreens, profileScreens, matchScreens, input: inputSlot.ref,
  }));
  challengePrompt = mountFriendChallenge(document.getElementById('menu')!, challenges);
  /** The way home first from a screen that the Settings cannot open over. */
  const showHome = (): void => { menu.menu.showContainer(); routing.router.show('m-step1'); menuScreens.mainMenu.render(); };
  openAlerts = () => {
    const visible = routing.router.visible();
    if (visible && visible !== 'm-settings' && !screenMeta(visible).toolbar) showHome();
    input.settingsUi.showSettings();
    lazy.when('m-settings', () => { profileScreens.settingsScreen.openTab('alerts'); });
  };
  push = account.push ? buildPush({
    push: account.push, tap: account.pushTap, kv: localStorageKv(),
    account: () => account.identity.view.session?.accountId ?? null,
    atHome: () => [null, undefined, 'm-step1'].includes(routing.router.visible()),
    conn: () => onlineView(core.host.S).conn, rules: () => onlineView(core.host.S).rules,
    resumeRoom: room => { showHome(); online.onlineActions.resumeRoom(room); menuScreens.onlineStatus.open('lobby'); },
    ready: () => account.account.ready, signedIn: () => !!account.identity.view.session,
    idle: () => core.host.inIdleMenu() && !inMatch(core.host.app),
    hostedRoom: () => {
      const c = onlineView(core.host.S).conn;
      return c.phase === 'waiting' && c.role === 'host' && !c.quick && !c.privateRoom && c.code ? c.code : null;
    },
    seat: () => online.online.service?.seatToken() ?? null,
    online: () => !['idle', 'failed'].includes(onlineView(core.host.S).conn.phase),
    friendsLoaded: () => !!account.friends.view().reply, loadFriends: () => { account.friends.poll(); },
    invited: () => challengeBlocks(challenges.view()),
    openFriends: () => { menu.menu.showContainer(); profileScreens.friendsScreen.open('requests'); },
    openLobby: () => { location.hash = '/play/online'; },
    openTournament: room => { showHome(); cup.join(room); cup.open(); },
    openGoals: () => { location.hash = '/quests'; },
    openSeason: () => { showHome(); menuScreens.mainMenu.openSeason(); },
    openNews: () => { showHome(); profileScreens.news.open(); },
    openPlaytest: () => { showHome(); menuScreens.modeSelect.returnFocus('play-pt-bot'); routing.router.show('m-sub'); menuScreens.modeSelect.render(); },
  }) : undefined;
  const input = inputSlot.bind(buildInput({ core, online, match, menu, routing, menuScreens, profileScreens, matchScreens, userActed: () => { dest.dispatch({ kind: 'user-acted' }); } }));
  const h = {
    core, ...visits, ...account, dest, ...match, ...online, ...routing, ...context,
    ...menuScreens, ...profileScreens, ...matchScreens, ...menu, ...input,
  };
  const navigation = navigationCallbacksSlot.bind(buildNavigation(h));
  bindNavigationEvents({ ...h, ...navigation });
  // Page-wide audio (#2304, #2299, #2315): unlock on the first gesture, the press sound, the menu music once per tick.
  const audio = wireAudio(document, core.host.S, () => onlineOpen(onlineView(core.host.S), challenges.view().state, cup.view().phase));
  return {
    ...h.frame, menu: h.menu, tournamentSetup: h.tournamentSetup,
    step: () => {
      account.presence.match(inMatch(core.host.app)); challenges.update(); invites.update();
      h.frame.step(); audio.frame(); cup.update(); push?.step();
      account.presence.match(inMatch(core.host.app)); challenges.update(); invites.update();
    },
    openRoomLink: () => { h.navigation.start(); if (core.host.S.profile) { cup.resume(); if (h.returns.stored()) void h.returns.load(); } },
    startAccount: () => startAccount(account, { core, mainMenu: menuScreens.mainMenu, rerenderVisible: () => { h.rerenderAllVisible(); }, resumeSession: navigation.resumeSession }),
    sendReferral: () => { void account.referralOffer.start(); },
    syncBoard: () => { void account.board.sync(); },
    refreshAccountViews: () => { h.rerenderMenuCards(); h.rerenderAllVisible(); },
    prepareCollectionReload: () => {
      // Explicit collection choices keep their established return home; a deferred link wins.
      const pending = h.dest.view.pendingDestination;
      const url = new URL(pending?.url ?? location.href);
      if (!pending && h.router.visible() === 'm-account') url.hash = '';
      history.replaceState(history.state, '', url);
    },
    perfFrame: perf.frame,
    sweepOpenMatches: () => h.openMatches.sweep(),
    warmScreens: () => { h.lazy.warm(); },
    preloadScreens: () => h.lazy.preload(),
    addressScreen: async () => { await Promise.all(startScreens(location.hash).map(id => h.lazy.ready(id))); },
  };
}
