import type { ScreenRouter } from './router';
import { $ } from './dom';
import type { Profile, ProfileRef, ProfileStats, Settings } from '../storage/types';
import type { GameAwardView } from '../profile/economy';
import type { Tournament } from '../tournament/model';
import type { ScreenHandle } from './screens/types';
import type { TournamentSetupHandle } from './screens/tournament-setup';
import type { OnboardDraft } from './screens/onboarding';
import type { ItemSlot } from '../data/items';
import type { ShopHandle } from './screens/shop';
import type { VisibleFeatures } from '../profile/features';

/**
 * Sicht der UI auf den geteilten Spielzustand. Wiring reicht das echte `Session`-Objekt (game/state.ts) durch:
 * Felder sind live und werden direkt gelesen und geschrieben, Arrays und Objekte (`devs`, `playerNames`,
 * `coopProf`, `custom`, `fx`, `tour`) werden an Ort und Stelle mutiert. Ein neues Settings-Feld ist ohne Änderung
 * hier und im Wiring sichtbar, sobald es im Pick unten steht.
 * Invariante (geprüft in tests/unit/ui/session-view.test.ts): `Session` ist dem Typ zuweisbar. Abgeleitete Werte
 * (Zielpunkte aus `turbo`: config/rules `targetScore`) werden nirgends mitgeschrieben, sondern bei Bedarf berechnet.
 */
export interface SessionView extends Pick<Settings, 'mode' | 'setsMode' | 'turbo' | 'level' | 'playerColor' | 'botColorChoice' | 'ballChoice'
  | 'custom' | 'devs' | 'playerNames' | 'coopProf' | 'fx' | 'vibration' | 'purist'> {
  profile: Profile | null;
  profiles: Profile[];
  /** Statistik je Profil-ID (live). */
  stats: Record<string, ProfileStats>;
  tour: Tournament;
  /** Phase vor der Pause (null, wenn nie pausiert). */
  readonly pausedFrom: string | null;
  /** Award des letzten Spiels je Seite (neues Tupel pro Spiel). */
  readonly lastAwards: readonly [GameAwardView | null, GameAwardView | null];
}

/** Lesende Ableitungen, die nicht im `Session`-Objekt liegen (Match-Phase, Menümodus, Blobfarben, Profilsuche). */
export interface SessionQuery {
  readonly phase: string;
  readonly menuMode: 'start' | 'pause';
  /** Was der Puristen-Modus sichtbar lässt (live, aus `profile/features`). */
  readonly features: VisibleFeatures;
  twoHumans(): boolean;
  profileById(id: ProfileRef | undefined): Profile | null;
  profileAt(i: number): Profile | null;
  blobColor(i: number): string;
}

export type ProfileFrom = 'step1' | 'step2' | 'tour';
export type SettingsFrom = 'step1' | 'step2' | 'pause';

/** Commands the screens trigger that still live in app.js (game flow, profile and settings views); Profil-Operationen: `ProfileActions`. */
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
  /** Inventar öffnen; im Puristen-Modus zurück ins Hauptmenü. */
  openInventory(): void;
  /** Puristen-Modus umschalten: speichert und zeichnet Skins, Profil-Button und Hauptmenü sofort neu. */
  setPurist(v: boolean): void;
  /** Kauft ein Item für das aktive Profil (zieht Gold ab, speichert Profil und Statistik, toastet). */
  buyItem(id: string): void;
  resumeGame(): void;
  /** "ANPFIFF!" / "WEITER": resume when paused, else start a new game. */
  startMatch(): void;
  /** Back to the main menu and reset the running match. */
  toMainMenu(): void;
  showTournament(): void;
  applyProfileToPlayer1(): void;
  /** Bumps a hidden-achievement counter on the active profile. */
  secret(key: string): void;
  newGame(): void;
  /** Spielende: neue Runde mit gleichem Setup (Turnier: zurück zum Spielplan). */
  newRound(): void;
  /** Spielende: Hauptmenü. */
  exitToMenu(): void;
  /** Tournament overlay aborted: back to the start menu. */
  leaveTournament(): void;
}

/** Profil-Operationen (bereitgestellt von app/profile-service.ts): ändern, anlegen, wechseln, ausrüsten; speichern und wenden die Folgen an. */
export interface ProfileActions {
  /** Profilfeld des aktiven Profils ändern: speichert und wendet die Folgen an. */
  setName(name: string): void;
  setColor(color: Profile['color']): void;
  setBall(ball: Profile['ball']): void;
  setCountry(country: string): void;
  setDevice(device: Profile['device']): void;
  /** Setzt Statistik und Erfolge des aktiven Profils zurück und speichert sie. */
  resetStats(): void;
  /** Creates and activates a new profile ("+ Neu" in the profile switcher). */
  create(): Profile;
  switchTo(id: string): void;
  /** Removes the active profile (callers check there is more than one), activates the first remaining one. */
  deleteActive(): Profile;
  /** Onboarding finished: creates and activates the profile (the screen switches the view). */
  createFromDraft(draft: OnboardDraft): Profile;
  /** Profil-Button (Farbe, Name, Flagge, Level-Badge) neu zeichnen; ohne Level im Puristen-Modus. */
  refreshButton(): void;
  /** Inventar: besessenes Item ausrüsten; Menüfigur wechselt sofort, Profil wird gespeichert. */
  equip(id: string): void;
  /** Inventar: Slot leeren (Kopfform fällt auf den Standard zurück). */
  unequip(slot: ItemSlot): void;
}

/** Lazy handles of mounted screens; callbacks access them after all screens have mounted. */
export interface ScreenRegistry {
  readonly mainMenu: ScreenHandle;
  readonly matchSetup: ScreenHandle;
  readonly tournamentSetup: TournamentSetupHandle;
  readonly gameOver: ScreenHandle;
  readonly shop: ShopHandle;
}

export interface UiContext {
  router: ScreenRouter;
  session: SessionView;
  query: SessionQuery;
  actions: UiActions;
  profileActions: ProfileActions;
  screens: ScreenRegistry;
  hasFine: boolean;
  hasCoarse: boolean;
}

export const menuEl = $('menu');
export const menuBtn = $('menubtn');
export const hasFine = matchMedia('(any-pointer:fine)').matches;
export const hasCoarse = matchMedia('(any-pointer:coarse)').matches;
