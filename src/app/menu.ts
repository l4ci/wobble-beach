import { $, replay } from '../ui/dom';
import { t } from '../i18n';
import { menuEl, menuBtn, deviceEnv, localInputCapabilities } from '../ui/device';
import { bindOutsideTap, menuBack as uiMenuBack, redrawAfterChipPick } from '../ui/menu-nav';
import { applyModeDefaults as uiApplyModeDefaults, renderControlHelp } from '../ui/mode-defaults';
import type { ScreenRouter } from '../ui/router';
import { createMenuKeyboard, type MenuKeyboard } from '../ui/keyboard-nav';
import { installScrollFade } from '../ui/components/scroll-fade';
import { installTextFit } from '../ui/components/text-fit';
import { configureChips } from '../ui/components/chips';
import type { ScreenHandle } from '../ui/screens/types';
import { inMatch } from './in-match';
import type { AppCore } from './core';

/** Was das Menü von der Verdrahtung braucht. Die Screens hängen erst nach dem Aufbau ein, daher Thunks. */
export interface MenuDeps {
  core: AppCore;
  router: ScreenRouter;
  screens: () => {
    onboarding: ScreenHandle; mainMenu: ScreenHandle; pauseMenu: ScreenHandle; profile: ScreenHandle;
    tournamentSetup: ScreenHandle; settings: ScreenHandle; matchSetup: ScreenHandle; onlineLobby: ScreenHandle;
  };
  resumeGame(): void;
  pauseGame(): void;
  releasePointerLock(): void;
  resetInput(): void;
  /** Neigung verweigert: 'tilt' gilt als Touch, der Hinweis darf sie nicht anpreisen */
  tiltDenied(): boolean;
  /** The start menu was entered (startup, back from a match, a tournament or an online game). */
  menuEntered?(): void;
}

export interface Menu extends MenuKeyboard {
  menuOpen(): boolean;
  menuBack(): void;
  openMenu(kind: 'start' | 'pause'): void;
  closeMenu(): void;
  /** Match-setup step: menu visible, toolbar button hidden, step 2 rendered. */
  showMatchSetup(): void;
  hideButton(): void;
  tourOpen(): boolean;
  /** Toolbar button: icon-only burger in a match, an X while the pause overlay or its Settings is open. */
  syncButton(): void;
  /** Expose only the container; retain the current panel, drafts and menu mode. */
  showContainer(): void;
  applyModeDefaults(): void;
  refreshHelp(): void;
}

/** Menü (Start & Pause): Öffnen/Schließen, Esc-Ebene zurück, Tastaturführung, Moduswechsel-Defaults, Chip-Nachlauf. */
export function createMenu(d: MenuDeps): Menu {
  const { app, S, devs, tour, match, twoHumans, applyColors } = d.core.host;
  const { saveSettings } = d.core.persistence;
  const { applyCoopProfiles, applyProfileToPlayer1 } = d.core.profiles;
  const { router } = d;
  const { menuKey, menuAction, kbRefocus, noteInput } = createMenuKeyboard(menuEl, router, () => menuBack());
  installScrollFade(menuEl);
  installTextFit(menuEl);
  menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // Maus/Touch: Fokusring wieder aus
  // Input kind decides whether a screen change moves focus (#832). A click without pointer (detail 0) comes from a keyboard, switch or screen reader.
  document.addEventListener('pointerdown', () => noteInput('pointer'), true);
  document.addEventListener('keydown', () => noteInput('other'), true);
  document.addEventListener('click', e => { if (e.detail === 0) noteInput('other'); }, true);
  const tourOpen = (): boolean => !$('tour').classList.contains('hidden');
  function menuOpen(): boolean { return !menuEl.classList.contains('hidden') || tourOpen(); }
  const menuBack = (): void => uiMenuBack({ router, tourDone: () => tour.stage === 'done', resumeGame: d.resumeGame });
  bindOutsideTap(menuEl, { router, tourDone: () => tour.stage === 'done', tourOpen: () => tourOpen() });
  // Nach jedem Chip-Klick (nach onPick): speichern und die passende Ansicht neu zeichnen
  configureChips({ afterPick(el) { void saveSettings(); redrawAfterChipPick(d.screens(), el); } });
  function syncButton(): void {
    const live = inMatch(match.phase) && !S.attract;   // the attract match behind onboarding (#1240) has no menu button
    menuBtn.classList.toggle('in-match', live);
    const open = live && !menuEl.classList.contains('hidden');
    menuBtn.classList.toggle('is-close', open);
    // The X names what pressing it does: Resume on the pause list, Back from Settings or Account.
    const xKey = router.visible() === 'm-pause' ? 'menu.pause.resume' : 'screens.common.back';
    const x = menuBtn.querySelector('.mb-x');
    if (x) {
      if (x.getAttribute('data-i18n-aria-label') !== xKey) x.setAttribute('data-i18n-aria-label', xKey);
      if (x.getAttribute('aria-label') !== t(xKey)) x.setAttribute('aria-label', t(xKey));
    }
    const titleKey = open ? xKey : 'hud.menuTitle';
    if (menuBtn.getAttribute('data-i18n-title') !== titleKey) menuBtn.setAttribute('data-i18n-title', titleKey);
    if (menuBtn.title !== t(titleKey)) menuBtn.title = t(titleKey);
  }
  function showContainer(): void { menuEl.classList.remove('hidden'); menuBtn.classList.toggle('hidden', !inMatch(match.phase) || !!S.attract); syncButton(); $('help').style.display = 'none'; }
  function openMenu(kind: 'start' | 'pause'): void {
    const s = d.screens();
    app.ui.menuMode = kind; showContainer();
    router.show(kind === 'pause' ? 'm-pause' : !S.profile ? 'm-onboard' : 'm-step1');
    if (kind !== 'pause') { s.mainMenu.render(); $('m-title').textContent = 'Wobble Beach'; if (!S.profile) s.onboarding.render(); replay($('m-step1')); replay($('m-brand')); } else { s.pauseMenu.render(); replay($('m-pause')); }
    d.releasePointerLock();
    d.resetInput();
    if (kind === 'start') d.menuEntered?.();
  }
  function closeMenu(): void { menuEl.classList.add('hidden'); menuBtn.classList.remove('hidden'); syncButton(); $('help').style.display = ''; }
  function showMatchSetup(): void { menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); app.ui.menuMode = 'start'; router.show('m-step2'); d.screens().matchSetup.render(); }
  const hideButton = (): void => menuBtn.classList.add('hidden');
  const applyModeDefaults = (): void => uiApplyModeDefaults({ session: S,
    ...localInputCapabilities(),
    gamepads: deviceEnv().gamepads, twoHumans, applyProfileToPlayer1, applyCoopProfiles, applyColors, refreshHelp });
  const refreshHelp = (): void => renderControlHelp({ mode: S.mode, two: twoHumans(), touchJump: S.touchJump, touchFixed: S.touchFixed, device0: devs[0], tiltDenied: d.tiltDenied(), bindings: S.bindings });
  menuBtn.addEventListener('click', e => {
    if (match.phase === 'menu') openMenu('start');
    else if (!menuEl.classList.contains('hidden')) menuBack();   // X: Resume from the pause list, one level back from Settings
    else d.pauseGame();
    if (e.detail > 0) menuBtn.blur();   // Maus/Touch: kein Fokus zurücklassen, sonst zeigt eine spätere Taste (Esc) den Fokusring
  });
  return { menuKey, menuAction, kbRefocus, noteInput, menuOpen, menuBack, openMenu, closeMenu, showMatchSetup, hideButton, tourOpen, syncButton, showContainer, applyModeDefaults, refreshHelp };
}
