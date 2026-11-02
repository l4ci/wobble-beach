import type { Profile } from '../config/types';
import type { VisibleFeatures } from '../profile/features';
import type { ScreenRouter } from '../ui/router';
import type { ScreenHandle } from '../ui/screens/types';

export interface ScreenNavDeps {
  router: Pick<ScreenRouter, 'show'>;
  mainMenu: Pick<ScreenHandle, 'render'>;
  shop: { open(): void };
  inventory: { show(): void };
  features(): Pick<VisibleFeatures, 'shop' | 'inventory'>;
  setMenuTitle(text: string): void;
}

/** Shop und Inventar sind im Puristen-Modus nicht erreichbar: ein direkter Aufruf führt ins Hauptmenü. */
export function createScreenNav(d: ScreenNavDeps) {
  const backToMainMenu = (): void => { d.router.show('m-step1'); d.mainMenu.render(); d.setMenuTitle('Wobble Beach'); };
  return {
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
    d.toast('Neigung nicht erlaubt – es gilt Touch');
  };
}

/** Mauszeiger freigeben, damit Menü, Spielende-Overlay und Spielplan klickbar sind. */
export function releasePointerLock(doc: Pick<Document, 'pointerLockElement' | 'exitPointerLock'> = document): void {
  try { if (doc.pointerLockElement) doc.exitPointerLock(); } catch (e) {}
}
