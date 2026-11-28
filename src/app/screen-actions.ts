import { shouldAutoPause } from '../game/auto-pause';
import { t } from '../i18n';
import { screensWhere, type ScreenId } from '../config/screens';
import type { GameMode } from '../config/rules';
import type { Profile } from '../config/types';
import type { VisibleFeatures } from '../profile/features';
import type { ScreenRouter } from '../ui/router';
import type { ScreenHandle } from '../ui/screens/types';

export interface ScreenNavDeps {
  router: Pick<ScreenRouter, 'show'>;
  mainMenu: Pick<ScreenHandle, 'render'>;
  shop: { open(): void };
  inventory: { show(): void };
  replays?: { open(): void };
  features(): Pick<VisibleFeatures, 'shop' | 'inventory'> & Partial<Pick<VisibleFeatures, 'replays'>>;
  setMenuTitle(text: string): void;
}

/** Shop und Inventar sind im Puristen-Modus nicht erreichbar: ein direkter Aufruf führt ins Hauptmenü. */
export function createScreenNav(d: ScreenNavDeps) {
  const backToMainMenu = (): void => { d.router.show('m-step1'); d.mainMenu.render(); d.setMenuTitle('Wobble Beach'); };
  return {
    openReplays(): void { if (d.features().replays) d.replays?.open(); else backToMainMenu(); },
    openShop(): void { if (d.features().shop) d.shop.open(); else backToMainMenu(); },
    openInventory(): void { if (d.features().inventory) d.inventory.show(); else backToMainMenu(); },
  };
}

export interface PuristDeps {
  session: { purist: boolean; profile: Profile | null };
  menuPhase(): boolean;
  saveSettings(): void;
  assignMenuSkins(profile: Profile | null): void;
  assignSkins(): void;
  refreshProfileButton(): void;
  renderMainMenu(): void;
}

/** Puristen-Modus umschalten: Werte bleiben, nur die Sicht wechselt sofort (Skins, Profil-Button, Hauptmenü). */
export function createSetPurist(d: PuristDeps): (v: boolean) => void {
  return v => {
    d.session.purist = v; d.saveSettings();
    if (d.menuPhase()) d.assignMenuSkins(d.session.profile); else d.assignSkins();
    d.refreshProfileButton(); d.renderMainMenu();
  };
}

export interface TiltDeniedDeps {
  uiState: { tiltDenied: boolean };
  devs: string[];
  tourPlayers(): { device: string }[];
  profile(): { device: string } | null;
  setProfileDevice(d: 'touch'): void;
  demoteOnboardingTilt(): void;
  refreshHelp(): void;
  /** Sichtbare Screens, die ihre Geräte-Auswahl neu zeichnen müssen. */
  rerenderVisible(): void;
  toast(text: string): void;
}

/** Neigung verweigert (iOS): alle Neigungs-Auswahlen werden zu Touch, der Hinweis erscheint als Toast (im Menü und im Match sichtbar). */
export function createTiltDenied(d: TiltDeniedDeps): () => void {
  return () => {
    d.uiState.tiltDenied = true;
    for (let i = 0; i < 2; i++) if (d.devs[i] === 'tilt') d.devs[i] = 'touch';
    for (const p of d.tourPlayers()) if (p.device === 'tilt') p.device = 'touch';
    if (d.profile()?.device === 'tilt') d.setProfileDevice('touch');
    d.demoteOnboardingTilt();
    d.refreshHelp();
    d.rerenderVisible();
    d.toast(t('screens.msg.tiltDenied'));
  };
}

/** Mauszeiger freigeben, damit Menü, Spielende-Overlay und Spielplan klickbar sind. */
export function releasePointerLock(doc: Pick<Document, 'pointerLockElement' | 'exitPointerLock'> = document): void {
  try { if (doc.pointerLockElement) doc.exitPointerLock(); } catch (e) {}
}

export interface InputActionsDeps {
  menu: { menuOpen(): boolean; menuBack(): void; kbRefocus(): void };
  state(): { mode: GameMode; phase: string };
  toMainMenu(): void;
  pauseGame(reason?: 'menu' | 'focus'): void;
}

/** Tastatur-/Fokus-Entscheidungen des Inputs: Escape und Auto-Pause. */
export function createInputActions(d: InputActionsDeps) {
  return {
    /** Im Menü: immer eine Ebene zurück (Pause → weiterspielen); Spielende: Hauptmenü; sonst Pause. */
    escape(): void {
      const { mode, phase } = d.state();
      if (d.menu.menuOpen()) { d.menu.menuBack(); d.menu.kbRefocus(); }
      else if (phase === 'over' && mode !== 'tournament') d.toMainMenu();
      else d.pauseGame();
    },
    autoPause(): void {
      const { mode, phase } = d.state();
      if (!d.menu.menuOpen() && shouldAutoPause(mode, phase)) d.pauseGame('focus');
    },
  };
}

export interface TournamentUiDeps {
  closeMenu(): void;
  hideMenuButton(): void;
  releasePointerLock(): void;
  showOverlay(): void;
}

export function createShowTournamentUi(d: TournamentUiDeps): () => void {
  return () => { d.closeMenu(); d.hideMenuButton(); d.releasePointerLock(); d.showOverlay(); };
}

/** Zeichnet jede sichtbare Ansicht neu, die in der Registry das Flag trägt (`deviceBound`: Geräte-Auswahl, `rerender`: Sprache/Konto). */
export function createRerenderVisible(d: { flag: 'deviceBound' | 'rerender'; router: Pick<ScreenRouter, 'isVisible'>; handles: ReadonlyMap<ScreenId, { render(): void }> }): () => void {
  const ids = screensWhere(d.flag);
  return () => { for (const id of ids) if (d.router.isVisible(id)) d.handles.get(id)?.render(); };
}

export interface ResizeDeps {
  resizeCanvas(): void;
  visibleScreen(): ScreenId | null;
  reorientWardrobe(): void;
  /** The Lobby home re-fits its large wobble after a resize or rotation (#1126). */
  reorientHome(): void;
  /** The zoom floor follows the window (#1559): the zoom bar or the Settings zoom row re-renders with the new fit. */
  rerenderZoom?(open: ScreenId): void;
}

/** Skalierung; bei offener Umkleide zusätzlich die Kamera an die neue Ausrichtung anpassen. */
export function createResizeHandler(d: ResizeDeps): () => void {
  return () => { d.resizeCanvas(); const open = d.visibleScreen(); if (open === 'm-inventory') d.reorientWardrobe(); else if (open === 'm-step1') d.reorientHome(); else if (open === 'm-zoom' || open === 'm-settings') d.rerenderZoom?.(open); };
}

/** iOS meldet die Neigungs-Berechtigung; nur "denied" löst die Umstellung auf Touch aus. */
export function createTiltPermissionHandler(onDenied: () => void): (state: string) => void {
  return s => { if (s === 'denied') onDenied(); };
}
