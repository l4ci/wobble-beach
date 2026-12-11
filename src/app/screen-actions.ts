import type { WardrobeOpenOptions } from '../ui/contracts/inventory';
import { shouldAutoPause } from '../game/auto-pause';
import { t } from '../i18n';
import { screensWhere, type ScreenId } from '../config/screens';
import type { GameMode } from '../config/rules';
import type { Profile } from '../config/types';
import type { VisibleFeatures } from '../profile/features';
import type { HomeReturn, ScreenRouter } from '../ui/router';

export interface ScreenNavDeps {
  home: Pick<HomeReturn, 'to'>;
  shop: { open(): void };
  inventory: { show(options?: WardrobeOpenOptions): void };
  replays?: { open(): void };
  features(): Pick<VisibleFeatures, 'shop' | 'inventory'> & Partial<Pick<VisibleFeatures, 'replays'>>;
}

/** Shop and inventory are unreachable in purist mode: a direct call leads to the main menu. */
export function createScreenNav(d: ScreenNavDeps) {
  const backToMainMenu = (): void => d.home.to('m-step1');
  return {
    openReplays(): void { if (d.features().replays) d.replays?.open(); else backToMainMenu(); },
    openShop(): void { if (d.features().shop) d.shop.open(); else backToMainMenu(); },
    openWardrobe(options?: WardrobeOpenOptions): void { if (d.features().inventory) d.inventory.show(options); else backToMainMenu(); },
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

/** Toggles purist mode: values stay, only the view changes at once (skins, profile button, main menu). */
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
  /** Visible screens that must redraw their device choice. */
  rerenderVisible(): void;
  toast(text: string): void;
}

/** Tilt denied (iOS): every tilt choice becomes touch, the hint appears as a toast (visible in the menu and in a match). */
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

/** Releases the mouse pointer so the menu, game-over overlay and bracket are clickable. */
export function releasePointerLock(doc: Pick<Document, 'pointerLockElement' | 'exitPointerLock'> = document): void {
  try { if (doc.pointerLockElement) doc.exitPointerLock(); } catch (e) {}
}

export interface InputActionsDeps {
  menu: { menuOpen(): boolean; menuBack(): void; kbRefocus(): void };
  state(): { mode: GameMode; phase: string };
  toMainMenu(): void;
  pauseGame(reason?: 'menu' | 'focus'): void;
}

/** Keyboard/focus decisions of the input: Escape and auto-pause. */
export function createInputActions(d: InputActionsDeps) {
  return {
    /** In the menu: always one level back (pause → resume); game over: main menu; else pause. */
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

/** Redraws every visible view that carries the flag in the registry (`deviceBound`: device choice, `rerender`: language/account). */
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

/** Scaling; with the wardrobe open, also fit the camera to the new orientation. */
export function createResizeHandler(d: ResizeDeps): () => void {
  return () => { d.resizeCanvas(); const open = d.visibleScreen(); if (open === 'm-inventory') d.reorientWardrobe(); else if (open === 'm-step1') d.reorientHome(); else if (open === 'm-zoom' || open === 'm-settings') d.rerenderZoom?.(open); };
}

/** iOS reports the tilt permission; only "denied" triggers the switch to touch. */
export function createTiltPermissionHandler(onDenied: () => void): (state: string) => void {
  return s => { if (s === 'denied') onDenied(); };
}
