import type { ScreenRouter } from './router';
import { $ } from './dom';
import type { ColorName } from '../data/colors';
import type { CustomRules, GameMode } from '../config/rules';
import type { Device, FxFlags, Profile, ProfileRef, ProfileStats } from '../storage/types';
import type { Tournament } from '../tournament/model';
import type { ScreenHandle } from './screens/types';
import type { TournamentSetupHandle } from './screens/tournament-setup';
import type { OnboardDraft } from './screens/onboarding';
import type { ItemSlot } from '../data/items';
import type { InventoryHandle } from './screens/inventory';
import type { ShopHandle } from './screens/shop';
import type { TwoPlayerEnv } from './device-lock';

/**
 * Live view of the app.js globals the UI reads (getters, always current). Arrays and objects
 * (`devs`, `playerNames`, `coopProf`, `custom`, `tour`) are the live originals and are mutated in
 * place; primitives are written through the typed setters. Task 16 moves this state into game/.
 */
export interface SessionView {
  readonly profile: Profile | null;
  readonly profiles: readonly Profile[];
  /** Statistik je Profil-ID (live). */
  readonly stats: Record<string, ProfileStats>;
  readonly tour: Tournament;
  readonly phase: string;
  /** Phase vor der Pause (null, wenn nie pausiert). */
  readonly pausedFrom: string | null;
  readonly mode: GameMode;
  readonly setsMode: 1 | 3;
  readonly turbo: boolean;
  readonly level: number;
  readonly playerColor: ColorName | 'random';
  readonly botColorChoice: ColorName | 'random';
  readonly ballChoice: number | 'random';
  readonly menuMode: 'start' | 'pause';
  readonly custom: CustomRules;
  readonly devs: [Device, Device];
  readonly playerNames: [string, string];
  readonly coopProf: [ProfileRef, ProfileRef];
  /** Live display flags, toggled in place by the settings screen. */
  readonly fx: FxFlags;
  readonly vibration: boolean;
  twoHumans(): boolean;
  profileById(id: ProfileRef | undefined): Profile | null;
  profileAt(i: number): Profile | null;
  blobColor(i: number): string;
  setMode(m: GameMode): void;
  setSetsMode(v: 1 | 3): void;
  /** Also derives the target score (10 with turbo, else 15). */
  setTurbo(v: boolean): void;
  setLevel(v: number): void;
  setPlayerColor(v: ColorName | 'random'): void;
  setBotColorChoice(v: ColorName | 'random'): void;
  setVibration(v: boolean): void;
}

export type ProfileFrom = 'step1' | 'step2' | 'tour';
export type SettingsFrom = 'step1' | 'step2' | 'pause';

/** Commands the screens trigger that still live in app.js (game flow, profile and settings views). */
export interface UiActions {
  saveSettings(): void;
  applyColors(reroll: boolean): void;
  applyCoopProfiles(): void;
  applyBallChoice(v: number | 'random'): void;
  applyModeDefaults(): void;
  showProfile(from: ProfileFrom, tab?: string): void;
  showSettings(from: SettingsFrom): void;
  openCredits(): void;
  openShop(): void;
  /** Kauft ein Item für das aktive Profil (zieht Gold ab, speichert Profil und Statistik, toastet). */
  buyItem(id: string): void;
  resumeGame(): void;
  /** "ANPFIFF!" / "WEITER": resume when paused, else start a new game. */
  startMatch(): void;
  /** Back to the main menu and reset the running match. */
  toMainMenu(): void;
  showTournament(): void;
  applyProfileToPlayer1(): void;
  /** Profilfeld des aktiven Profils ändern: speichert und wendet die Folgen an. */
  setProfileName(name: string): void;
  setProfileColor(color: Profile['color']): void;
  setProfileBall(ball: Profile['ball']): void;
  setProfileCountry(country: string): void;
  setProfileDevice(device: Profile['device']): void;
  /** Setzt Statistik und Erfolge des aktiven Profils zurück und speichert sie. */
  resetActiveStats(): void;
  /** Bumps a hidden-achievement counter on the active profile. */
  secret(key: string): void;
  /** Creates and activates a new profile ("+ Neu" in the profile switcher). */
  newProfile(): Profile;
  switchProfile(id: string): void;
  /** Removes the active profile (callers check there is more than one), activates the first remaining one. */
  deleteActiveProfile(): Profile;
  /** Onboarding finished: creates and activates the profile (the screen switches the view). */
  createProfile(draft: OnboardDraft): Profile;
  newGame(): void;
  /** Spielende: neue Runde mit gleichem Setup (Turnier: zurück zum Spielplan). */
  newRound(): void;
  /** Spielende: Hauptmenü. */
  exitToMenu(): void;
  /** Inventar: besessenes Item ausrüsten; Menüfigur wechselt sofort, Profil wird gespeichert. */
  equipItem(id: string): void;
  /** Inventar: Slot leeren (Kopfform fällt auf den Standard zurück). */
  unequipSlot(slot: ItemSlot): void;
  /** Tournament overlay aborted: back to the start menu. */
  leaveTournament(): void;
}

/** Lazy handles of mounted screens; callbacks access them after all screens have mounted. */
export interface ScreenRegistry {
  readonly mainMenu: ScreenHandle;
  readonly matchSetup: ScreenHandle;
  readonly tournamentSetup: TournamentSetupHandle;
  readonly gameOver: ScreenHandle;
  readonly inventory: InventoryHandle;
  readonly shop: ShopHandle;
  readonly modeSelect: ScreenHandle;
}

export interface UiContext {
  router: ScreenRouter;
  session: SessionView;
  actions: UiActions;
  screens: ScreenRegistry;
  hasFine: boolean;
  hasCoarse: boolean;
  /** Live gelesene Geräte-Fakten (kein Cache): jede Auswertung sieht Tastatur, Rotation und Gamepad von jetzt. */
  deviceEnv(): TwoPlayerEnv;
}

export const menuEl = $('menu');
export const menuBtn = $('menubtn');
export const hasFine = matchMedia('(any-pointer:fine)').matches;
export const hasCoarse = matchMedia('(any-pointer:coarse)').matches;

/** Sammelt die Browser-Abfragen für `twoPlayerLock` (nur hier, nie in der reinen Funktion). */
export function deviceEnv(): TwoPlayerEnv {
  const fine = matchMedia('(any-pointer:fine)').matches || matchMedia('(any-hover:hover)').matches;
  const pads = navigator.getGamepads?.() ?? [];
  return {
    coarseOnly: matchMedia('(any-pointer:coarse)').matches && !fine,
    shortSide: Math.min(innerWidth, innerHeight),
    gamepads: pads.reduce((n, g) => n + (g?.connected ? 1 : 0), 0),
  };
}
