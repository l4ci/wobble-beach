import { installLanguageEffects } from '../language';
import { createMenu } from '../menu';
import { rendersGameOver } from '../match-phase';
import { releasePointerLock } from '../screen-actions';
import { match } from '../host';
import { applyI18n } from '../../ui/i18n-dom';
import { screensWhere } from '../../config/screens';
import type { ScreenDef, HiddenHost } from '../../ui/router';
import type { Handles } from './handles';

/** Menu area: language effects, screen registration and the menu controller. Runs after every screen is mounted. */
export function buildMenu(h: Handles): void {
  applyI18n(document);   // feste Texte der Screens und von index.html in der Startsprache
  // Menü-Karten, zu denen man ohne eigenes render() zurückkehrt (Zurück aus Einstellungen/Profil): auch versteckt neu zeichnen
  h.rerenderMenuCards = (): void => { for (const s of [h.mainMenu, h.modeSelect, h.pauseMenu, h.matchSetup, h.tournamentSetup, h.onlineLobby, h.onlineStatus]) s.render(); };
  installLanguageEffects({ rerenderVisible: () => { h.matchStatus.render(); h.rerenderMenuCards(); h.rerenderAllVisible(); if (rendersGameOver(match.phase)) h.gameOver.render(); h.menu.refreshHelp(); } });
  registerScreens(h);
  h.menu = createMenu({
    router: h.router,
    screens: () => ({ onboarding: h.onboarding, mainMenu: h.mainMenu, pauseMenu: h.pauseMenu, profile: h.profileScreen, tournamentSetup: h.tournamentSetup, settings: h.settingsScreen, matchSetup: h.matchSetup, onlineLobby: h.onlineLobby }),
    resumeGame: h.session.resumeGame, pauseGame: h.session.pauseGame, releasePointerLock, resetInput: () => h.inputApi.resetAll(),
    tiltDenied: () => h.inputApi.tilt.permission() === 'denied',
    menuEntered: () => h.saveConflictGate.menuEntered(),
  });
}

function registerScreens(h: Handles): void {
  // Registrierungs-Reihenfolge = Vorrang von router.visible(): #tour (CSS-Klasse) zuerst, dann die Panels (hidden-Attribut)
  const register = (s: { def: ScreenDef; render(): void }, host: HiddenHost): void => { h.router.register(s.def, host); h.screenHandles.set(s.def.id, s); };
  register(h.tournamentOverlay, h.tournamentOverlay.host);
  for (const s of [h.onboarding, h.profileScreen, h.statsScreen, h.settingsScreen, h.adminScreen, h.credits, h.notFound, h.news, h.shop, h.inventory, h.replays, h.replayViewer]) register(s, s.el);
  for (const s of [h.tournamentSetup, h.matchSetup, h.onlineStatus, h.onlineLobby, h.pauseMenu, h.modeSelect, h.mainMenu]) register(s, s.el);
  // Eine Ansicht mit Flag, die niemand registriert hat, wäre ein stilles No-op: lieber Startfehler.
  for (const id of [...screensWhere('deviceBound'), ...screensWhere('rerender')]) if (!h.screenHandles.has(id)) throw new Error(`Screen ${id} is flagged for re-render but was never registered`);
}
