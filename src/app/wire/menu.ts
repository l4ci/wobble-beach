import { installLanguageEffects } from '../language';
import { createMenu } from '../menu';
import { rendersGameOver } from '../match-phase';
import { releasePointerLock } from '../screen-actions';
import { applyI18n } from '../../ui/i18n-dom';
import { screensWhere } from '../../config/screens';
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
  profileScreens: Pick<ProfileScreens, 'onboarding' | 'profileScreen' | 'statsScreen' | 'questScreen' | 'settingsScreen' | 'adminScreen' | 'leaderboardScreen' | 'credits' | 'career' | 'notFound' | 'news' | 'shop' | 'inventory' | 'replays' | 'replayViewer' | 'zoomBar'>;
  matchScreens: Pick<MatchScreens, 'tournamentOverlay' | 'gameOver'>;
  input: Pick<InputGroup, 'inputApi'>;
}

/** Menu area: language effects, screen registration and the menu controller. Runs after every screen is mounted. */
export function buildMenu(h: MenuInputs): MenuGroup {
  const { match } = h.core.host;
  const { refreshQuests } = h.core.quests;
  applyI18n(document);   // feste Texte der Screens und von index.html in der Startsprache
  // Menü-Karten, zu denen man ohne eigenes render() zurückkehrt (Zurück aus Einstellungen/Profil): auch versteckt neu zeichnen
  const rerenderMenuCards = (): void => { for (const s of [h.menuScreens.mainMenu, h.menuScreens.modeSelect, h.menuScreens.pauseMenu, h.menuScreens.matchSetup, h.menuScreens.tournamentSetup, h.menuScreens.onlineLobby, h.menuScreens.onlineStatus]) s.render(); };
  installLanguageEffects({ rerenderVisible: () => { h.menuScreens.matchStatus.render(); rerenderMenuCards(); h.routing.rerenderAllVisible(); if (rendersGameOver(match.phase)) h.matchScreens.gameOver.render(); menu.refreshHelp(); } });
  registerScreens(h);
  const menu = createMenu({
    core: h.core,
    router: h.routing.router, home: h.routing.home,
    screens: () => ({ onboarding: h.profileScreens.onboarding, mainMenu: h.menuScreens.mainMenu, pauseMenu: h.menuScreens.pauseMenu, profile: h.profileScreens.profileScreen, tournamentSetup: h.menuScreens.tournamentSetup, settings: h.profileScreens.settingsScreen, matchSetup: h.menuScreens.matchSetup, onlineLobby: h.menuScreens.onlineLobby }),
    pauseGame: h.match.session.pauseGame, releasePointerLock, resetInput: () => h.input.inputApi.resetAll(),
    tiltDenied: () => h.input.inputApi.tilt.permission() === 'denied',
    menuEntered: () => { refreshQuests(true); h.account.saveConflictGate.menuEntered(); },
  });
  return { menu, rerenderMenuCards };
}

function registerScreens(h: MenuInputs): void {
  // Registrierungs-Reihenfolge = Vorrang von router.visible(): #tour (CSS-Klasse) zuerst, dann die Panels (hidden-Attribut)
  const register = (s: { def: ScreenDef; render(): void }, host: HiddenHost): void => { h.routing.router.register(s.def, host); h.routing.screenHandles.set(s.def.id, s); };
  register(h.matchScreens.tournamentOverlay, h.matchScreens.tournamentOverlay.host);
  for (const s of [h.profileScreens.onboarding, h.profileScreens.profileScreen, h.profileScreens.statsScreen, h.profileScreens.questScreen, h.profileScreens.settingsScreen, h.profileScreens.adminScreen, h.profileScreens.leaderboardScreen, h.profileScreens.credits, h.profileScreens.career, h.profileScreens.notFound, h.profileScreens.news, h.profileScreens.shop, h.profileScreens.inventory, h.profileScreens.replays, h.profileScreens.replayViewer, h.profileScreens.zoomBar]) register(s, screenHost(s));
  for (const s of [h.menuScreens.tournamentSetup, h.menuScreens.matchSetup, h.menuScreens.onlineStatus, h.menuScreens.onlineLobby, h.menuScreens.pauseMenu, h.menuScreens.modeSelect, h.menuScreens.mainMenu]) register(s, s.el);
  // Eine Ansicht mit Flag, die niemand registriert hat, wäre ein stilles No-op: lieber Startfehler.
  for (const id of [...screensWhere('deviceBound'), ...screensWhere('rerender')]) if (!h.routing.screenHandles.has(id)) throw new Error(`Screen ${id} is flagged for re-render but was never registered`);
}
