import type { AdminStats } from '../../packages/shared';
import type { InputCapabilities, InputSelection } from '../profile/input-selection';
import type { ScreenRouter } from './router';
import type { SettingsReturnTarget } from './settings-return';
import type { Lang } from '../i18n';
import { $ } from './dom';
import type { CustomRules } from '../config/rules';
import type { Profile, ProfileRef, ProfileStats, Settings } from '../config/types';
import type { GameAwardView } from '../profile/economy';
import type { Tournament } from '../tournament/model';
import type { ScreenHandle } from './screens/types';
import type { TournamentSetupHandle } from './screens/tournament-setup';
import type { OnboardDraft } from './screens/onboarding';
import type { ItemSlot } from '../data/items';
import type { ShopHandle } from './screens/shop';
import type { TwoPlayerEnv } from './device-lock';
import type { VisibleFeatures } from '../profile/features';
import type { ReplayDoc, ReplayVerdict } from '../storage/replay-codec';
import type { RuleInputs } from '../config/rules';

/**
 * Sicht der UI auf den geteilten Spielzustand. Wiring reicht das echte `Session`-Objekt (game/state.ts) durch:
 * Felder sind live und werden direkt gelesen und geschrieben, Arrays und Objekte (`devs`, `playerNames`,
 * `coopProf`, `custom`, `fx`, `tour`) werden an Ort und Stelle mutiert. Ein neues Settings-Feld ist ohne Änderung
 * hier und im Wiring sichtbar, sobald es im Pick unten steht.
 * Invariante (geprüft in tests/unit/ui/session-view.test.ts): `Session` ist dem Typ zuweisbar. Abgeleitete Werte
 * (Zielpunkte aus `turbo`: config/rules `targetScore`) werden nirgends mitgeschrieben, sondern bei Bedarf berechnet.
 */
export interface SessionView extends Pick<Settings, 'mode' | 'setsMode' | 'turbo' | 'level' | 'playerColor' | 'botColorChoice'
  | 'inputPreferences' | 'custom' | 'devs' | 'playerNames' | 'coopProf' | 'fx' | 'vibration' | 'touchJump' | 'touchFixed' | 'touchAutoHide' | 'pointSound' | 'tiltSensitivity' | 'purist' | 'lang' | 'newsRead'> {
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
  readonly matchOverview: MatchOverview;
  inputSelection(id?: string | null): InputSelection;
  readonly phase: string;
  readonly menuMode: 'start' | 'pause';
  /** Was der Puristen-Modus sichtbar lässt (live, aus `profile/features`). */
  readonly features: VisibleFeatures;
  /** Neigung verweigert (live): Anzeigen zeigen das effektive Gerät. */
  readonly tiltDenied: boolean;
  /** Sensor available and permission granted; live so Settings never offers an unusable action. */
  readonly tiltReady: boolean;
  readonly online: OnlineView;
  twoHumans(): boolean;
  profileById(id: ProfileRef | undefined): Profile | null;
  profileAt(i: number): Profile | null;
  blobColor(i: number): string;
  /** Raw bot identity from the prepared or active match (never generates). */
  botName(i: number): string;
}

/** Effective current-match facts; translation belongs to the screen render. */
export interface MatchOverview {
  readonly participants: readonly [MatchParticipant, MatchParticipant];
  readonly maxSets: number;
  readonly speedFactor: number;
  readonly custom: boolean;
  /** Effective custom rules, null while the standard rules apply. */
  readonly customRules: CustomRules | null;
}
export interface MatchParticipant {
  readonly name: string;
  readonly color: string;
  readonly difficulty: number | null;
}

/** What a side shows the other (`Cosmetics` of net/protocol); the UI never imports net or game. */
export interface OnlineLook { name: string; color: string; /** Display-only peer claim; `XX` = unknown. */ country: string; /** null = unknown. */ level: number | null }
export type OnlineConnPhase = 'idle' | 'waiting' | 'connecting' | 'found' | 'failed';
export type OnlineFailure = 'not-found' | 'full' | 'no-direct' | 'version' | 'closed' | 'room-gone' | 'queue-full' | 'nobody' | 'other';

/** Live view of `game/state.ts` `OnlineState`: the way to the other side, the host's rules, both looks and the match end. */
export interface OnlineAfkSide { readonly warning: boolean; readonly left: number }
export type OnlineAfkEnd = Readonly<
  | { kind: 'scored'; winner: 0 | 1; basis: 'sets' | 'points' | 'tiebreak'; sets: readonly [number, number]; score: readonly [number, number] }
  | { kind: 'unscored'; reason: 'untouched' | 'simultaneous' }
>;
export interface OnlineView {
  /** 0 = host. */
  readonly side: number;
  readonly rules: RuleInputs;
  /** `[host, guest]`. */
  readonly cosmetics: readonly [OnlineLook, OnlineLook];
  /** The match: `idle` (none), `playing`, held by a pause (`paused-local`, `paused-remote`) or a lost link (`reconnecting`), `ended`. */
  readonly phase: 'idle' | 'playing' | 'paused-local' | 'paused-remote' | 'reconnecting' | 'ended';
  /** Why the other side paused (shown while we wait); null when it is not paused. */
  readonly pauseRemote: 'menu' | 'focus' | null;
  /** Whole seconds left of the reconnect window. */
  readonly reconnectLeft: number;
  /** Whole seconds until the current pause automatically ends the match. */
  readonly pauseLeft: number;
  /** Both sides are paused: the auto-end countdown is frozen at `pauseLeft`. */
  readonly pauseHeld: boolean;
  /** Remaining match-wide pause budgets in seconds, `[host, guest]`. */
  readonly pauseBudgetLeft: readonly [number, number];
  readonly canEndPause: boolean;
  /** Inactivity warning per side `[host, guest]`: `left` = whole seconds until the match would end for inactivity. */
  readonly afk: readonly [OnlineAfkSide, OnlineAfkSide];
  /** The agreed AFK end (winner and score, or why none); null for any other ending. */
  readonly afkEnd?: OnlineAfkEnd | null;
  readonly connectionAlive: boolean;
  readonly message: string;
  readonly conn: {
    readonly phase: OnlineConnPhase;
    readonly role: 'host' | 'guest' | null;
    readonly code: string;
    readonly error: OnlineFailure | null;
    readonly pairType: string | null;
    readonly rematch: { readonly mine: boolean };
    readonly quick: boolean;
    readonly alternatives: boolean;
    readonly background: boolean;
    readonly acceptLeft: number | null;
  };
}

export type ProfileFrom = 'step1' | 'step2' | 'tour';

/** Online flow (app/online-service.ts). The screens only call these and read `query.online`. */
export interface OnlineActions {
  /** Opens a room with these rules; the code arrives in `query.online.conn.code`. */
  host(rules: RuleInputs): void;
  /** `viaLink`: the code came from a room link (`?room=CODE`), which the host's invite achievement counts; typing a code does not. */
  join(code: string, viaLink?: boolean): void;
  /** Quick match: the server pairs us with whoever searches for the same build; the host starts the match by itself. */
  quick(): void;
  /** Quick match, while it waits: plays a bot match and lets the search go on; a match found then asks first (`start()`). */
  playBotWhileWaiting(): void;
  /** Host only, once `conn.phase` is `found`: begins the match. */
  start(): void;
  /** After a match: asks for another one; it starts when both asked. */
  rematch(): void;
  /** Ends an eligible confirmed opponent pause; eligibility is rechecked by the app. */
  endPause(): void;
  /** Closes the room or link and forgets the match; the screens decide where to go next. */
  leave(): void;
}

/** Commands the screens trigger that still live in app.js (game flow, profile and settings views); Profil-Operationen: `ProfileActions`. */
export interface UiActions {
  /** Fragt die Neigungs-Berechtigung an (iOS); nur aus einem Klick-Handler aufrufen. */
  requestTilt(): Promise<boolean>;
  /** Sets the current holding angle as neutral, without changing permission or sensitivity. */
  recalibrateTilt(): void;
  saveSettings(): void;
  applyColors(reroll: boolean): void;
  applyCoopProfiles(): void;
  applyModeDefaults(): void;
  showProfile(from: ProfileFrom): void;
  /** Statistik/Erfolge als eigene Ansicht; `from` entscheidet, wohin „Schließen“ führt. */
  showStats(from: 'menu' | 'profile', tab: 'stats' | 'ach'): void;
  showSettings(): void;
  returnFromSettings(target: SettingsReturnTarget): void;
  openCredits(): void;
  /** News overlay on `id`, the newest entry when omitted. */
  openNews(id?: string): void;
  openReplays(): void;
  openShop(): void;
  /** Inventar öffnen; im Puristen-Modus zurück ins Hauptmenü. */
  openInventory(): void;
  /** Inventar: Kamera auf die Menü-Figur fahren (`true`) bzw. zurück (`false`). */
  focusMenuFigure(on: boolean, focus?: 'head' | 'body'): void;
  /** Puristen-Modus umschalten: speichert und zeichnet Skins, Profil-Button und Hauptmenü sofort neu. */
  setPurist(v: boolean): void;
  /** Sprache wechseln: speichert die Wahl, wirkt sofort auf alle Screens, Canvas-Texte und den Seitenkopf. */
  setLanguage(lang: Lang): void;
  /** Kauft ein Item für das aktive Profil (zieht Gold ab, speichert Profil und Statistik, toastet). */
  buyItem(id: string): boolean;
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
  online: OnlineActions;
}

/** Profil-Operationen (bereitgestellt von app/profile-service.ts): ändern, anlegen, wechseln, ausrüsten; speichern und wenden die Folgen an. */
export interface ProfileActions {
  /** Wardrobe Random tile (#577): equips Random for the ball or colour; while worn it rerolls the pick. */
  equipRandom(kind: 'ball' | 'color'): void;
  /** Profilfeld des aktiven Profils ändern: speichert und wendet die Folgen an. */
  setName(name: string): void;
  setColor(color: Profile['color']): void;
  setCountry(country: string): void;
  setDevice(device: Profile['device']): void;
  setInputs(selection: InputSelection, id?: string | null): void;
  /** Creates and activates a new profile ("+ Neu" in the profile switcher). */
  create(): Profile;
  switchTo(id: string): void;
  /** Removes the active profile; activates the first remaining one, or leaves no active profile. */
  deleteActive(): Profile;
  /** Onboarding finished: creates and activates the profile (the screen switches the view). */
  createFromDraft(draft: OnboardDraft): Profile;
  /** Profil-Button (Farbe, Name, Flagge, Level-Badge) neu zeichnen; ohne Level im Puristen-Modus. */
  refreshButton(): void;
  /** Inventar: besessenes Item ausrüsten; Menüfigur wechselt sofort, Profil wird gespeichert. */
  equip(id: string): void;
  /** Inventar: Item probeweise an der Menüfigur zeigen (nur Session, nie gespeichert, kein Besitz nötig). */
  preview(id: string): void;
  /** Inventar: Vorschau verwerfen, die Figur trägt wieder den gespeicherten Skin. */
  clearPreview(): void;
  /** Inventar: Slot leeren (Kopfform fällt auf den Standard zurück). */
  unequip(slot: ItemSlot): void;
}

/** Lazy handles of mounted screens; callbacks access them after all screens have mounted. */
export interface ScreenRegistry {
  readonly onboarding: ScreenHandle;
  readonly mainMenu: ScreenHandle;
  readonly matchSetup: ScreenHandle;
  readonly tournamentSetup: TournamentSetupHandle;
  readonly gameOver: ScreenHandle;
  readonly shop: ShopHandle;
  readonly modeSelect: ScreenHandle;
  readonly onlineLobby: ScreenHandle;
  readonly onlineStatus: ScreenHandle;
}

/** Server identity; local profiles and saves remain independent. */
export interface AccountSession { readonly accountId: string; readonly isAdmin: boolean; readonly email?: string; readonly csrfToken: string }
export interface AccountView {
  readonly enabled: boolean;
  readonly session: AccountSession | null;
  readonly pendingConfirmation: boolean;
  readonly busy: boolean;
  readonly status: 'idle' | 'signed-out' | 'sent' | 'error' | 'invalid-link' | 'unavailable' | 'rate-limited' | 'cloud-deleted';
  readonly pendingDeletion?: boolean;
  readonly deletionStatus?: 'idle' | 'sent' | 'error' | 'unavailable' | 'rate-limited' | 'deleted';
}
export interface AccountActions {
  requestDeletion?(): Promise<void>;
  confirmDeletion?(): Promise<void>;
  /** Clears a failed deletion request so the box can close; the final stage keeps its status. */
  dismissDeletion?(): void;
  refresh(): Promise<void>;
  requestLink(email: string): Promise<void>;
  confirm(): Promise<void>;
  logout(): Promise<void>;
}
export interface AccountSaveCandidate { readonly source: 'local' | 'device' | 'account'; readonly localId?: string; readonly collection: readonly { key: string; body: unknown; updatedAt: number }[] }
export interface AccountSaveSnapshot extends AccountSaveCandidateSummary { readonly id: string; readonly name: string; readonly revision: number }
export interface AccountSaveCandidateSummary { readonly collection: readonly { key: string; body: unknown; updatedAt: number }[] }
export interface AccountSaveView {
  readonly scope: string | null; readonly epoch: number; readonly busy: boolean;
  /** The original guest save is held back; with a session the player can explicitly play it again. */
  readonly guestHeld: boolean;
  readonly status: 'disabled' | 'signed-out' | 'choose' | 'conflict' | 'ready' | 'pending' | 'paused' | 'device-bound' | 'rate-limited' | 'error' | 'local-error';
  readonly candidates: readonly AccountSaveCandidate[];
  readonly snapshots: readonly AccountSaveSnapshot[];
}
export interface AccountSaveActions {
  reactivate?(): Promise<void>;
  refresh(): Promise<void>;
  select(choice: 'local' | 'device' | 'account', localId?: string): Promise<void>;
  restore(id: string): Promise<void>;
  loadSnapshots(): Promise<void>;
  newDevice(): Promise<void>;
  playAsGuest(): Promise<void>;
}
export interface AccountUi { readonly view: AccountView; readonly actions: AccountActions; readonly saves?: { readonly view: AccountSaveView; readonly actions: AccountSaveActions }; open(): void }


export interface AdminView { readonly allowed: boolean; readonly status: 'idle' | 'loading' | 'ready' | 'error' | 'denied'; readonly stats: AdminStats | null }
export interface AdminUi { readonly view: AdminView; refresh(): Promise<void>; open(): void }

export interface ReplayViewerUi {
  readonly view: { readonly tick: number; readonly length: number; readonly playing: boolean; readonly loading: boolean; readonly doc: ReplayDoc | null };
  toggle(): void; pause(): void; seek(tick: number): void; step(n: number): void; close(): void;
}
export interface UiContext {
  replayViewer?: ReplayViewerUi;
  replays: { share?(id: string): Promise<string>; list(): readonly ReplayDoc[]; /** Full re-simulation; only the final checksum decides, not the build stamp. */ verify(doc: ReplayDoc): ReplayVerdict; remove(id: string): boolean | Promise<boolean>; refresh?(): Promise<void>; source?(): 'account' | 'local'; signedIn?(): boolean; open?(doc: ReplayDoc): void; /** The latest finished match was refused by the store (size or storage limit). */ refused?(): boolean };
  admin?: AdminUi;
  account?: AccountUi;
  /** App-owned cadence; screens only consume it when the reminder becomes visible. */
  accountNudge?: { readonly due: boolean; shown(): void };
  router: ScreenRouter;
  session: SessionView;
  query: SessionQuery;
  actions: UiActions;
  profileActions: ProfileActions;
  screens: ScreenRegistry;
  hasFine: boolean;
  hasCoarse: boolean;
  /** Touch-Gerät mit Orientierungssensor-API: „Neigung“ ist als Gerät wählbar (#132) */
  hasTilt: boolean;
  hasGamepadApi: boolean;
  /** Live gelesene Geräte-Fakten (kein Cache): jede Auswertung sieht Tastatur, Rotation und Gamepad von jetzt. */
  deviceEnv(): TwoPlayerEnv;
}

export const menuEl = $('menu');
export const menuBtn = $('menubtn');
export const hasFine = matchMedia('(any-pointer:fine)').matches;
export const hasCoarse = matchMedia('(any-pointer:coarse)').matches;
export const hasTilt = hasCoarse && typeof DeviceOrientationEvent !== 'undefined';
/** The browser exposes the Gamepad API; says nothing about connected pads. */
export const hasGamepadApi = typeof navigator.getGamepads === 'function';

/** Local assignments must follow hardware changes without rewriting solo input preferences. */
export function localInputCapabilities(): InputCapabilities {
  const coarse = matchMedia('(any-pointer:coarse)').matches;
  return { hasFine: matchMedia('(any-pointer:fine)').matches, hasCoarse: coarse, hasTilt: coarse && typeof DeviceOrientationEvent !== 'undefined', hasGamepadApi };
}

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
