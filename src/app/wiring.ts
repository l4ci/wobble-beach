import { fpsOverlayVisible } from './fps-overlay';
import type { createMenu } from './menu';
import type { mountTournamentSetup } from '../ui/screens/tournament-setup';
import { buildAccount, startAccount } from './wire/account';
import { buildMatch } from './wire/match';
import { buildVisits } from './wire/visits';
import { buildOnline } from './wire/online';
import { buildRouting } from './wire/routing';
import { buildUiContext } from './wire/ui-context';
import { mountMenuScreens, mountProfileScreens, mountMatchScreens } from './wire/screens';
import { buildMenu } from './wire/menu';
import { buildInput } from './wire/input';
import { buildNavigation, bindNavigationEvents, createDestinationState } from './navigation/wire';
import { late } from './late';
import type { MenuScreens, ProfileScreens, MatchScreens } from './wire/screens';
import type { MenuGroup } from './wire/menu';
import type { InputGroup } from './wire/input';
import type { OnlineGroup } from './wire/online';
import type { NavigationGroup } from './navigation/wire';
import type { AppCore } from './core';

/** Was der Bootstrap vom aufgebauten Spiel braucht. */
export interface Wired {
  step(): void;
  draw(alpha?: number): void;
  menu: ReturnType<typeof createMenu>;
  tournamentSetup: ReturnType<typeof mountTournamentSetup>;
  /** `?room=CODE` in the address, if any: joins that waiting room, after the onboarding when there is no profile yet. */
  openRoomLink(): void;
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
  /** Whether the FPS counter may be painted on the current screen. */
  fpsVisible(): boolean;
  /** Mounts the screens fetched on first open (#1878): at idle after the menu works, or before it in test builds. */
  /** Starts loading the late screens' code, mounting nothing (#1878). */
  warmScreens(): void;
  preloadScreens(): Promise<void>;
}

/**
 * Baut Screens, Input und Spielschleifen-Callbacks zusammen. Nur Konstruktion; Verhalten lebt in den Modulen, die hier verdrahtet werden.
 * Jeder Bereich gibt seine fertige Gruppe zurück. Nur echte Rückbezüge auf später gebaute Bereiche laufen über benannte Slots.
 */
export function wire(core: AppCore): Wired {
  const menuScreensSlot = late<MenuScreens>('menu screens');
  const profileScreensSlot = late<ProfileScreens>('profile screens');
  const matchScreensSlot = late<MatchScreens>('match screens');
  const menuSlot = late<MenuGroup>('menu');
  const inputSlot = late<InputGroup>('input and frame');
  const onlineSlot = late<OnlineGroup>('online');
  const navigationSlot = late<NavigationGroup>('navigation callbacks');

  const visits = buildVisits({ core });
  const account = buildAccount({
    core, visits, menuScreens: menuScreensSlot.ref, profileScreens: profileScreensSlot.ref,
  });
  const dest = createDestinationState(account.accountLinks);
  const match = buildMatch({ core, visits, account, menu: menuSlot.ref, input: inputSlot.ref, online: onlineSlot.ref, screens: matchScreensSlot.ref });
  const online = onlineSlot.bind(buildOnline({
    core, match, visits, input: inputSlot.ref, menu: menuSlot.ref,
    matchScreens: matchScreensSlot.ref, menuScreens: menuScreensSlot.ref,
    navigation: navigationSlot.ref, destination: { dest }, account,
  }));
  const routing = buildRouting({
    core, match, menu: menuSlot.ref, menuScreens: menuScreensSlot.ref, profileScreens: profileScreensSlot.ref,
  });
  const context = buildUiContext({
    core, account, match, online, routing, navigation: match, destination: { dest }, menu: menuSlot.ref,
    menuScreens: menuScreensSlot.ref, profileScreens: profileScreensSlot.ref,
    matchScreens: matchScreensSlot.ref, input: inputSlot.ref,
  });
  const menuScreens = menuScreensSlot.bind(mountMenuScreens({ core, context, match, routing }));
  const profileScreens = profileScreensSlot.bind(mountProfileScreens({
    core, context, routing, account, menuScreens, match,
    menu: menuSlot.ref, navigation: navigationSlot.ref,
  }));
  const matchScreens = matchScreensSlot.bind(mountMatchScreens({ core, context, input: inputSlot.ref }));
  const menu = menuSlot.bind(buildMenu({
    core, routing, account, match, menuScreens, profileScreens, matchScreens, input: inputSlot.ref,
  }));
  const input = inputSlot.bind(buildInput({ core, match, menu, routing, menuScreens, profileScreens, matchScreens }));
  const h = {
    core, ...visits, ...account, dest, ...match, ...online, ...routing, ...context,
    ...menuScreens, ...profileScreens, ...matchScreens, ...menu, ...input,
  };
  const navigation = navigationSlot.bind(buildNavigation(h));
  bindNavigationEvents({ ...h, ...navigation });
  let eventMinute = -1;
  const refreshEvent = (): void => {
    if (h.router.visible() !== 'm-sub') return;
    const now = h.uiCtx.weeklyEvent?.now();
    if (now === undefined) return;
    const minute = Math.floor(now / 60_000);
    if (minute === eventMinute) return;
    eventMinute = minute;
    h.modeSelect.render();
  };
  // Monday UTC is a minute boundary. Actions independently recheck admission at the click.
  setInterval(refreshEvent, 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { eventMinute = -1; refreshEvent(); }
  });
  return {
    ...h.frame, menu: h.menu, tournamentSetup: h.tournamentSetup,
    openRoomLink: () => { h.navigation.start(); },
    startAccount: () => startAccount(account, { core, mainMenu: menuScreens.mainMenu, dest, navigation: match.navigation }),
    sendReferral: () => { void account.referralOffer.start(); },
    syncBoard: () => { void account.board.sync(); },
    refreshAccountViews: () => { h.rerenderMenuCards(); h.rerenderAllVisible(); },
    prepareCollectionReload: () => {
      // Explicit collection choices keep their established return home; a deferred link wins.
      const url = new URL(h.dest.pendingDestination?.url ?? location.href);
      if (!h.dest.pendingDestination && h.router.visible() === 'm-profile' && h.profileScreen.tab() === 'account') url.hash = '';
      history.replaceState(history.state, '', url);
    },
    fpsVisible: () => fpsOverlayVisible(h.menu.menuOpen(), h.router.visible()),
    warmScreens: () => { h.lazy.warm(); },
    preloadScreens: () => h.lazy.preload(),
  };
}
