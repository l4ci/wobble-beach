import { $, replay } from '../ui/dom';
import { menuEl, menuBtn, hasFine, hasCoarse, hasTilt, deviceEnv, localInputCapabilities } from '../ui/context';
import { menuBack as uiMenuBack, redrawAfterChipPick } from '../ui/menu-nav';
import { applyModeDefaults as uiApplyModeDefaults, renderControlHelp } from '../ui/mode-defaults';
import type { ScreenRouter } from '../ui/router';
import { createMenuKeyboard, type MenuKeyboard } from '../ui/keyboard-nav';
import { configureChips } from '../ui/components/chips';
import type { ScreenHandle } from '../ui/screens/types';
import { app, S, devs, tour, match, twoHumans } from './host';
import { saveSettings } from './persistence';
import { applyCoopProfiles, applyProfileToPlayer1 } from './profile-service';

/** Was das Menü von der Verdrahtung braucht. Die Screens hängen erst nach dem Aufbau ein, daher Thunks. */
export interface MenuDeps {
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
}

export interface Menu extends MenuKeyboard {
  menuOpen(): boolean;
  menuBack(): void;
  openMenu(kind: 'start' | 'pause'): void;
  closeMenu(): void;
  /** Expose only the container; retain the current panel, drafts and menu mode. */
  showContainer(): void;
  applyModeDefaults(): void;
  refreshHelp(): void;
}

/** Menü (Start & Pause): Öffnen/Schließen, Esc-Ebene zurück, Tastaturführung, Moduswechsel-Defaults, Chip-Nachlauf. */
export function createMenu(d: MenuDeps): Menu {
  const { router } = d;
  const { menuKey, kbRefocus } = createMenuKeyboard(menuEl, router);
  menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // Maus/Touch: Fokusring wieder aus
  function menuOpen(): boolean { return !menuEl.classList.contains('hidden') || !$('tour').classList.contains('hidden'); }
  const menuBack = (): void => uiMenuBack({ router, tourDone: () => tour.stage === 'done', resumeGame: d.resumeGame });
  // Nach jedem Chip-Klick (nach onPick): speichern und die passende Ansicht neu zeichnen
  configureChips({ afterPick(el) { saveSettings(); redrawAfterChipPick(d.screens(), el); } });
  function showContainer(): void { menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); $('help').style.display = 'none'; }
  function openMenu(kind: 'start' | 'pause'): void {
    const s = d.screens();
    app.ui.menuMode = kind; showContainer();
    router.show(kind === 'pause' ? 'm-pause' : !S.profile ? 'm-onboard' : 'm-step1');
    if (kind !== 'pause' && !S.profile) s.onboarding.render();
    if (kind !== 'pause') { s.mainMenu.render(); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); replay($('m-brand')); } else { s.pauseMenu.render(); replay($('m-pause')); }
    d.releasePointerLock();
    d.resetInput();
  }
  function closeMenu(): void { menuEl.classList.add('hidden'); menuBtn.classList.remove('hidden'); $('help').style.display = ''; }
  const applyModeDefaults = (): void => uiApplyModeDefaults({ session: S,
    ...(S.mode === '2p' ? localInputCapabilities() : { hasFine, hasCoarse, hasTilt }),
    gamepads: deviceEnv().gamepads, twoHumans, applyProfileToPlayer1, applyCoopProfiles, refreshHelp });
  const refreshHelp = (): void => renderControlHelp({ mode: S.mode, two: twoHumans(), touchJump: S.touchJump, touchFixed: S.touchFixed, device0: devs[0], tiltDenied: d.tiltDenied() });
  menuBtn.addEventListener('click', () => { if (match.phase === 'menu') openMenu('start'); else d.pauseGame(); });
  return { menuKey, kbRefocus, menuOpen, menuBack, openMenu, closeMenu, showContainer, applyModeDefaults, refreshHelp };
}
