import { teamMatch } from '../game/team-match';
import { $, replay } from '../ui/dom';
import { t } from '../i18n';
import { menuEl, menuBtn, deviceEnv, localInputCapabilities } from '../ui/device';
import { bindOutsideTap, menuBack as uiMenuBack } from '../ui/menu-nav';
import { applyModeDefaults as uiApplyModeDefaults, renderControlHelp } from '../ui/mode-defaults';
import type { HomeReturn, ScreenRouter } from '../ui/router';
import { createMenuKeyboard, type MenuKeyboard } from '../ui/keyboard-nav';
import { installScrollFade } from '../ui/components/scroll-fade';
import { installTextFit } from '../ui/components/text-fit';
import { enterScreen, type PreparedScreenHandle, type ScreenHandle } from '../ui/screens/types';
import { isMatchLive, isMatchPresent } from '../sim/phase-class';
import type { AppCore } from './core';
import type { Device } from '../config/types';

/** What the menu needs from the wiring. The screens attach only after setup, hence thunks. */
export interface MenuDeps {
  core: AppCore;
  router: ScreenRouter;
  home: Pick<HomeReturn, 'title'>;
  screens: () => {
    onboarding: ScreenHandle; mainMenu: ScreenHandle; pauseMenu: ScreenHandle; profile: ScreenHandle;
    tournamentSetup: ScreenHandle; settings: ScreenHandle; matchSetup: PreparedScreenHandle; onlineLobby: ScreenHandle;
  };
  pauseGame(): void;
  releasePointerLock(): void;
  resetInput(): void;
  /** Tilt denied: 'tilt' counts as touch, the hint must not advertise it */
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
  /** Toolbar button: icon-only burger in a match and on its result, an X while the pause overlay or its Settings is open. */
  syncButton(): void;
  /** Expose only the container; retain the current panel, drafts and menu mode. */
  showContainer(): void;
  applyModeDefaults(): void;
  refreshHelp(): void;
}

/** Menu (start & pause): open/close, Esc one level back, keyboard navigation, mode-change defaults. */
export function createMenu(d: MenuDeps): Menu {
  const { app, S, devs, tour, match, twoHumans, applyColors } = d.core.host;
  const { applyCoopProfiles, applyProfileToPlayer1 } = d.core.profiles;
  const { router } = d;
  const { menuKey, menuAction, kbRefocus, noteInput } = createMenuKeyboard(menuEl, router, () => menuBack());
  installScrollFade(menuEl);
  installTextFit(menuEl);
  menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // mouse/touch: focus ring off again
  // Input kind decides whether a screen change moves focus (#832). A click without pointer (detail 0) comes from a keyboard, switch or screen reader.
  document.addEventListener('pointerdown', () => noteInput('pointer'), true);
  document.addEventListener('keydown', () => noteInput('other'), true);
  document.addEventListener('click', e => { if (e.detail === 0) noteInput('other'); }, true);
  // Read by id: the overlay is mounted after the start (#2980), and closed until then.
  const tourOpen = (): boolean => document.getElementById('tour')?.classList.contains('hidden') === false;
  function menuOpen(): boolean { return !menuEl.classList.contains('hidden') || tourOpen(); }
  const menuBack = (): void => uiMenuBack({ router, tourDone: () => tour.stage === 'done' });
  bindOutsideTap(menuEl, { router, tourDone: () => tour.stage === 'done', tourOpen: () => tourOpen() });
  function syncButton(): void {
    // The result belongs to the match: the icon stays until the player leaves it (#3098). The attract match behind onboarding (#1240) has no menu button.
    const inMatch = isMatchPresent(match.phase) && !S.attract;
    menuBtn.classList.toggle('in-match', inMatch);
    menuBtn.classList.toggle('at-result', inMatch && !isMatchLive(match.phase));   // toasts and the help line grow only while the match is live (#2726)
    const open = inMatch && !menuEl.classList.contains('hidden');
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
  function showContainer(): void { menuEl.classList.remove('hidden'); menuBtn.classList.toggle('hidden', !isMatchLive(match.phase) || !!S.attract); syncButton(); $('help').style.display = 'none'; }
  function openMenu(kind: 'start' | 'pause'): void {
    const s = d.screens();
    app.ui.menuMode = kind; showContainer();
    router.show(kind === 'pause' ? 'm-pause' : !S.profile ? 'm-onboard' : 'm-step1');
    if (kind !== 'pause') { s.mainMenu.render(); d.home.title(); if (!S.profile) s.onboarding.render(); replay($('m-step1')); replay($('m-brand')); } else { enterScreen(s.pauseMenu); replay($('m-pause')); }
    d.releasePointerLock();
    d.resetInput();
    if (kind === 'start') d.menuEntered?.();
  }
  function closeMenu(): void { menuEl.classList.add('hidden'); menuBtn.classList.remove('hidden'); syncButton(); $('help').style.display = ''; }
  function showMatchSetup(): void { menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); app.ui.menuMode = 'start'; router.show('m-step2'); enterScreen(d.screens().matchSetup); }
  const hideButton = (): void => menuBtn.classList.add('hidden');
  const applyModeDefaults = (): void => uiApplyModeDefaults({ session: S,
    ...localInputCapabilities(),
    gamepads: deviceEnv().gamepads, twoHumans, applyProfileToPlayer1, applyCoopProfiles, applyColors, refreshHelp });
  /** The devices the help line names (#2645): none on the tournament overview, where the bracket sets them per match. */
  const helpDevices = (): [Device | null, Device | null] => {
    if (S.mode === 'tournament' && !isMatchPresent(match.phase)) return [null, null];
    return twoHumans() ? [devs[0], devs[1]] : [devs[0], null];
  };
  const refreshHelp = (): void => renderControlHelp({ mode: S.mode, two: twoHumans(), touchJump: S.touchJump, touchFixed: S.touchFixed, touchAutoHide: S.touchAutoHide, devices: helpDevices(), team: teamMatch(S)?.seats, tiltDenied: d.tiltDenied(), bindings: S.bindings });
  menuBtn.addEventListener('click', e => {
    if (match.phase === 'menu') openMenu('start');
    else if (!menuEl.classList.contains('hidden')) menuBack();   // X: Resume from the pause list, one level back from Settings
    else d.pauseGame();
    if (e.detail > 0) menuBtn.blur();   // mouse/touch: leave no focus, or a later key (Esc) shows the focus ring
  });
  return { menuKey, menuAction, kbRefocus, noteInput, menuOpen, menuBack, openMenu, closeMenu, showMatchSetup, hideButton, tourOpen, syncButton, showContainer, applyModeDefaults, refreshHelp };
}
