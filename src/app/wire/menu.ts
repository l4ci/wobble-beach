import { installLanguageEffects } from '../language';
import { createMenu } from '../menu';
import { rendersGameOver } from '../match-phase';
import { releasePointerLock } from '../screen-actions';
import { applyI18n } from '../../ui/i18n-dom';
import { SCREEN_IDS, type ScreenId } from '../../config/screens';
import type { ScreenDef, HiddenHost } from '../../ui/router';
import type { RoutingGroup } from './routing';
import type { AccountGroup } from './account';
import type { MatchGroup } from './match';
import type { MenuScreens, ProfileScreens, MatchScreens } from './screens';
import type { InputGroup } from './input';
import type { AppCore } from '../core';
import { screenHost } from '../lazy-screen';

export interface MenuGroup {
  menu: ReturnType<typeof createMenu>;
  rerenderMenuCards(): void;
}

interface MenuInputs {
  core: AppCore;
  routing: Pick<RoutingGroup, 'router' | 'home' | 'screenHandles' | 'rerenderAllVisible'>;
  account: Pick<AccountGroup, 'saveConflictGate'>;
  match: Pick<MatchGroup, 'session'>;
  menuScreens: Pick<MenuScreens, 'matchStatus' | 'mainMenu' | 'modeSelect' | 'pauseMenu' | 'matchSetup' | 'tournamentSetup' | 'onlineLobby' | 'onlineStatus'>;
  profileScreens: Pick<ProfileScreens, 'onboarding' | 'profileScreen' | 'accountScreen' | 'newProfileScreen' | 'questScreen' | 'settingsScreen' | 'adminScreen' | 'leaderboardScreen' | 'playerScreen' | 'friendsScreen' | 'ownProfileScreen' | 'credits' | 'feedbackScreen' | 'career' | 'notFound' | 'news' | 'inventory' | 'replays' | 'replayViewer' | 'watchView' | 'cupScreen' | 'rankedChoice' | 'playtestScreen' | 'teamScreen' | 'bonusRunScreen' | 'zoomBar' | 'touchEditor'>;
  matchScreens: Pick<MatchScreens, 'tournamentOverlay' | 'gameOver'>;
  input: Pick<InputGroup, 'inputApi'>;
}

/** Menu area: language effects, screen registration and the menu controller. Runs after every screen is mounted. */
export function buildMenu(h: MenuInputs): MenuGroup {
  const { match } = h.core.host;
  const { refreshQuests } = h.core.quests;
  applyI18n(document);   // fixed texts of the screens and of index.html in the start language
  // Menu cards one returns to without their own render() (Back from settings/profile): redraw them even while hidden
  // The home screen waits for its first opening, which draws it: a late text that arrives during the boot must not show its choices on a screen still hidden.
  let homeOpened = false;
  const rerenderMenuCards = (): void => { for (const s of [...(homeOpened ? [h.menuScreens.mainMenu] : []), h.menuScreens.modeSelect, h.menuScreens.pauseMenu, h.menuScreens.matchSetup, h.menuScreens.tournamentSetup, h.menuScreens.onlineLobby, h.menuScreens.onlineStatus]) s.render(); };
  installLanguageEffects({ rerenderVisible: () => { h.menuScreens.matchStatus.render(); rerenderMenuCards(); h.routing.rerenderAllVisible(); if (rendersGameOver(match.phase)) h.matchScreens.gameOver.render(); menu.refreshHelp(); } });
  registerScreens(h);
  const menu = createMenu({
    core: h.core,
    router: h.routing.router, home: h.routing.home,
    screens: () => ({ onboarding: h.profileScreens.onboarding, mainMenu: h.menuScreens.mainMenu, pauseMenu: h.menuScreens.pauseMenu, profile: h.profileScreens.profileScreen, tournamentSetup: h.menuScreens.tournamentSetup, settings: h.profileScreens.settingsScreen, matchSetup: h.menuScreens.matchSetup, onlineLobby: h.menuScreens.onlineLobby }),
    pauseGame: h.match.session.pauseGame, releasePointerLock, resetInput: () => h.input.inputApi.resetAll(),
    tiltDenied: () => h.input.inputApi.tilt.permission() === 'denied',
    menuEntered: () => { homeOpened = true; refreshQuests(true); h.account.saveConflictGate.menuEntered(); },
  });
  return { menu, rerenderMenuCards };
}

/** Screens that the router does not hold: each is an overlay that the match shows and hides itself. */
const UNREGISTERED: readonly ScreenId[] = [
  'gameover',           // follows the match phase (app/match-phase.ts)
  'online-end',         // opened by the end of an online match
  'online-pause',       // opened by the pause state of an online match
  'online-quick-bar',   // bar over the court during an online match
];

function registerScreens(h: MenuInputs): void {
  // Registration order = precedence of router.visible(): #tour (CSS class) first, then the panels (hidden attribute)
  const register = (s: { def: ScreenDef; render(): void }, host: HiddenHost): void => { h.routing.router.register(s.def, host); h.routing.screenHandles.set(s.def.id, s); };
  register(h.matchScreens.tournamentOverlay, screenHost(h.matchScreens.tournamentOverlay));
  for (const s of [h.profileScreens.onboarding, h.profileScreens.profileScreen, h.profileScreens.accountScreen, h.profileScreens.newProfileScreen, h.profileScreens.questScreen, h.profileScreens.settingsScreen, h.profileScreens.adminScreen, h.profileScreens.leaderboardScreen, h.profileScreens.rankedChoice, h.profileScreens.playtestScreen, h.profileScreens.teamScreen, h.profileScreens.bonusRunScreen, h.profileScreens.playerScreen, h.profileScreens.friendsScreen, h.profileScreens.ownProfileScreen, h.profileScreens.credits, h.profileScreens.feedbackScreen, h.profileScreens.career, h.profileScreens.notFound, h.profileScreens.news, h.profileScreens.inventory, h.profileScreens.replays, h.profileScreens.replayViewer, h.profileScreens.watchView, h.profileScreens.cupScreen, h.profileScreens.zoomBar, h.profileScreens.touchEditor]) register(s, screenHost(s));
  for (const s of [h.menuScreens.tournamentSetup, h.menuScreens.matchSetup, h.menuScreens.onlineStatus, h.menuScreens.onlineLobby, h.menuScreens.pauseMenu, h.menuScreens.modeSelect, h.menuScreens.mainMenu]) register(s, screenHost(s));
  // A view that nobody registered would never show: better a startup error.
  const missing = SCREEN_IDS.filter(id => !h.routing.screenHandles.has(id) && !UNREGISTERED.includes(id));
  if (missing.length) throw new Error(`Screens never registered: ${missing.join(', ')}`);
}
