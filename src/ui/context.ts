import type { WardrobeOpenOptions } from './contracts/inventory';
import type { FirstMatch } from '../profile/play-history';
import type { ViewZoomUi } from './contracts/view-zoom';
import type { FullscreenUi } from './contracts/fullscreen';
import type { ReferralOfferUi } from './contracts/referral-offer';
import type { WeeklyEventPorts } from './contracts/weekly-event';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import type { InputSelection } from '../profile/input-selection';
import type { HomeReturn, ScreenRouter } from './router';
import type { SettingsReturnTarget } from './settings-return';
import type { Lang } from '../i18n';
import type { CustomRules } from '../config/rules';
import type { Profile, ProfileRef, ProfileStats, Settings } from '../config/types';
import type { Bindings } from '../config/bindings';
import type { GameAwardView } from '../profile/economy';
import type { Tournament } from '../tournament/model';
import type { PreparedScreenHandle, ScreenHandle } from './screens/types';
import type { TournamentSetupHandle } from './screens/tournament-setup';
import type { OnboardDraft } from './screens/onboarding';
import type { ProfileTab } from './screens/profile';
import type { ItemSlot } from '../data/items';
import type { CosmeticSet } from '../data/cosmetic-sets';
import type { CareerPorts } from './screens/career-model';
import type { OnlineStatusHandle } from './screens/online-status';
import type { TwoPlayerEnv } from './device-lock';
import type { RecentUnlocks } from '../profile/recent-unlocks';
import type { VisibleFeatures } from '../profile/features';
import type { ReplayDoc, ReplayVerdict } from '../storage/replay-codec';
import type { OnlineView } from '../config/online-view';
import type { OnlineActions, RatingPorts } from './contracts/online';
import type { FriendsUi } from './contracts/friends';
import type { ChallengesUi } from './contracts/challenges';
import type { QuestUi } from './contracts/quests';
import type { AccountUi } from './contracts/account';
import type { BoardUi } from './contracts/board';
import type { LeaderboardUi } from './contracts/leaderboard';
import type { PublicProfilesUi } from './contracts/public-profile';
import type { ReferralUi } from './contracts/referral';
import type { AdminUi } from './contracts/admin';
import type { ReplayViewerUi } from './contracts/replay';
import type { EconomyPorts } from './contracts/economy';

/**
 * The UI's view of the shared game state. Wiring passes the real `Session` object (game/state.ts) through:
 * fields are live and are read and written directly; arrays and objects (`devs`, `playerNames`,
 * `coopProf`, `custom`, `fx`, `tour`) are mutated in place. A new settings field is visible here and in the wiring
 * without change once it is in the Pick below.
 * Invariant (checked in tests/unit/ui/session-view.test.ts): `Session` is assignable to the type. Derived values
 * (target points from `turbo`: config/rules `targetScore`) are never stored alongside, but computed when needed.
 */
export interface SessionView extends Pick<Settings, 'mode' | 'setsMode' | 'turbo' | 'level' | 'playerColor' | 'botColorChoice'
  | 'inputPreferences' | 'bindings' | 'custom' | 'devs' | 'playerNames' | 'coopProf' | 'fx' | 'vibration' | 'touchJump' | 'touchFixed' | 'touchAutoHide' | 'pointSound' | 'tiltSensitivity' | 'purist' | 'lang' | 'newsRead' | 'playCounts' | 'lastPlayedMode'> {
  profile: Profile | null;
  profiles: Profile[];
  /** Stats per profile id (live). */
  stats: Record<string, ProfileStats>;
  /** A new player's first match (#2160): `due` after onboarding, `playing` during that first match. */
  readonly firstMatch: FirstMatch;
  tour: Tournament;
  /** Phase before the pause (null if never paused). */
  readonly pausedFrom: string | null;
  /** Award of the last game per side (new tuple per game). */
  readonly lastAwards: readonly [GameAwardView | null, GameAwardView | null];
}

/** Read-only derivations that are not in the `Session` object (match phase, menu mode, blob colours, profile lookup). */
export interface SessionQuery {
  /** Local calendar for acquiring cosmetics; independent of match scenery. */
  itemSeasons?(): readonly import('../data/seasons').SeasonId[];
  /** Milliseconds until the season's sale ends, from the same local calendar; `undefined` when it is not on sale. */
  itemSeasonRemaining?(id: import('../data/seasons').SeasonId): number | undefined;
  readonly matchOverview: MatchOverview;
  /** Sets won and finished set results of the current match, as the simulation holds them (the result board, #1204). */
  readonly matchScore: MatchScore;
  inputSelection(id?: string | null): InputSelection;
  readonly phase: string;
  readonly menuMode: 'start' | 'pause';
  /** What purist mode leaves visible (live, from `profile/features`). */
  readonly features: VisibleFeatures;
  /** Tilt denied (live): displays show the effective device. */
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
/** Confirmed set results; the side with more sets has won once the match is over. */
export interface MatchScore {
  readonly sets: readonly [number, number];
  readonly setScores: readonly (readonly [number, number])[];
  /** Match stats the court paints at the end; the result board repeats them because it covers that area. */
  readonly stats: { readonly longest: number; readonly smashes: readonly [number, number]; readonly faults: readonly [number, number] };
}
export interface MatchParticipant {
  readonly name: string;
  readonly color: string;
  readonly difficulty: number | null;
}

export type ProfileFrom = 'step1' | 'step2' | 'tour' | 'card';
/** Opener of the leaderboard card: the profile header rank, the lobby's Ranked card, or a direct address. */
export type LeaderboardFrom = 'profile' | 'play' | 'direct';

/** Commands the screens trigger that still live in app.js (game flow, profile and settings views); profile operations: `ProfileActions`. */
export interface UiActions {
  /** Requests the tilt permission (iOS); call only from a click handler. */
  requestTilt(): Promise<boolean>;
  /** Sets the current holding angle as neutral, without changing permission or sensitivity. */
  recalibrateTilt(): void;
  saveSettings(): void;
  /** Control bindings (#838): puts `b` into the session at once (input reads it live) and saves; false when the save failed. */
  saveBindings(b: Bindings): Promise<boolean>;
  applyColors(reroll: boolean): void;
  applyCoopProfiles(): void;
  applyModeDefaults(): void;
  showProfile(from: ProfileFrom, tab?: ProfileTab): void;
  /** The own profile card (#2325 T4), opened by the home profile pill. */
  showOwnProfile(): void;
  /** Quests as a card view; Close returns to `from` and focuses `opener`. */
  showQuests(from: 'menu' | 'pause', opener: HTMLElement): void;
  /** Stats/achievements as their own view; `from` decides where "Close" leads and which panes it offers (`StatsFrom`). */
  showStats(from: 'menu' | 'pause' | 'card', tab: 'stats' | 'ach'): void;
  showSettings(): void;
  returnFromSettings(target: SettingsReturnTarget): void;
  openCredits(): void;
  /** News overlay on `id`, the newest entry when omitted. */
  openNews(id?: string): void;
  /** Leaderboard card; Back returns to `from` (a direct address returns to the online lobby). Nothing opens without the account service. */
  openLeaderboard(from: LeaderboardFrom): void;
  /** The friends list (#2326) through its address; only a signed-in player reaches it. */
  openFriends(): void;
  openReplays(): void;
  /** Opens the inventory; in purist mode back to the main menu. */
  openInventory(): void;
  openWardrobe(options?: WardrobeOpenOptions): void;
  /** Inventory: move the camera onto the menu figure (`true`) or back (`false`). */
  focusMenuFigure(on: boolean, focus?: 'head' | 'body'): void;
  /** Toggles purist mode: saves and redraws skins, profile button and main menu at once. */
  setPurist(v: boolean): void;
  /** Changes the language: saves the choice, applies at once to all screens, canvas texts and the page head. Returns true if the language really changed. */
  setLanguage(lang: Lang): Promise<boolean>;
  /** Buys an item for the active profile (deducts gold, saves profile and stats, toasts). */
  buyItem(id: string): boolean | Promise<boolean>;
  resumeGame(): void;
  /** "KICK OFF!" / "RESUME": resume when paused, else start a new game. */
  startMatch(): void;
  /** Back to the main menu and reset the running match. */
  toMainMenu(): void;
  showTournament(): void;
  applyProfileToPlayer1(): void;
  /** Bumps a hidden-achievement counter on the active profile. */
  secret(key: string): void;
  newGame(): void;
  /** Game over: new round with the same setup (tournament: back to the bracket). */
  newRound(): void;
  /** Game over: main menu. */
  exitToMenu(): void;
  /** Tournament overlay aborted: back to the start menu. */
  leaveTournament(): void;
  online: OnlineActions;
}

/** Profile operations (provided by app/profile-service.ts): change, create, switch, equip; they save and apply the follow-ups. */
export interface ProfileActions {
  /** Wardrobe Random tile (#577): equips Random for the ball or colour; while worn it rerolls the pick. */
  equipRandom(kind: 'ball' | 'color'): void;
  /** Changes a field of the active profile: saves and applies the follow-ups. */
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
  /** Redraws the profile button (colour, name, flag, level badge); without level in purist mode. */
  refreshButton(): void;
  /** Achievements (#1406): pays every open tier of achievement `id` to the active profile, saves its stats and toasts; returns the gold paid (0: nothing open). */
  claimAchievement(id: string, rewardTier?: number): number | Promise<number>;
  /** Inventory: equip an owned item; the menu figure changes at once, the profile is saved. */
  equip(id: string): void;
  /** Inventory: show an item on trial on the menu figure (session only, never saved, no ownership needed). */
  preview(id: string): void;
  /** Inventory: discard the preview; the figure wears the saved skin again. */
  clearPreview(): void;
  /** Inventory: clear a slot (head shape falls back to the default). */
  unequip(slot: ItemSlot): void;
}

/** Lazy handles of mounted screens; callbacks access them after all screens have mounted. */
export interface ScreenRegistry {
  readonly onboarding: ScreenHandle;
  readonly mainMenu: ScreenHandle;
  readonly matchSetup: PreparedScreenHandle;
  readonly tournamentSetup: TournamentSetupHandle;
  readonly gameOver: ScreenHandle;
  readonly modeSelect: ScreenHandle;
  readonly onlineLobby: ScreenHandle;
  readonly onlineStatus: OnlineStatusHandle;
}


/** Device facts a picker or option list reads (capabilities plus the live environment). */
export type DevicePorts = Pick<UiContext, 'hasFine' | 'hasCoarse' | 'hasTilt' | 'hasGamepadApi' | 'deviceEnv'>;

/** Cosmetic sets (#1282): the wardrobe buys and wears sets; app/profile-service.ts saves and announces. */
export interface CosmeticSetUi {
  list: readonly CosmeticSet[];
  /** Buys every missing part for the set price; false (with the purchase toast) when the set is not buyable. */
  buySet(id: string): boolean | Promise<boolean>;
  /** Equips every owned part of the set; other slots go back to their default (#1974). */
  equipSet(id: string): void;
}

/** The server's achievement reward tiers of the active scope (account, profile, economy mode), cached by one owner (#1950). */
export interface AchievementRewardsUi {
  /** undefined: the profile's economy is local, so no server tiers apply; null: no reply yet, or the server's answer is unknown. */
  tiers(profileId: string): AchievementRewardTiers | null | undefined;
  /**
   * Starts a read unless one is in flight or a failed read's minute wait is active. `missing` reuses known tiers;
   * `refresh` replaces them with a minute floor; `reset` invalidates the reply and any read in flight for a real change.
   */
  load(profileId: string, when?: 'missing' | 'refresh' | 'reset'): void;
  /** Called when a reply lands; the screens repaint without reading again. */
  subscribe(fn: () => void): () => void;
}

/**
 * Gamepad capture for rebinding (#838), wrapping the input layer: `capture` reports the next fresh button press once
 * (B and losing the pad call `onCancel`) and blocks menu and play input meanwhile; the returned function ends it silently.
 */
export interface BindingPadPort {
  capture(onButton: (index: number) => void, onCancel: () => void): () => void;
  /** connected: any live pad; standard: any live pad with the standard mapping. */
  state(): { connected: boolean; standard: boolean };
}

export interface UiContext {
  fullscreen?: FullscreenUi;
  /** The question before an invite link's code is stored (#1806); the start menu shows it. */
  referralOffer?: ReferralOfferUi;
  /** Read-only server tiers for the claim view and the menu badge, one owner for both (#1950, app/achievement-rewards.ts). */
  achievementRewards?: AchievementRewardsUi;

  /** Canonical set list and purchase/wear actions. */
  sets?: CosmeticSetUi;
  quests?: QuestUi;
  weeklyEvent?: WeeklyEventPorts;
  /** Starts a career match (#1725); absent, the career screen offers no Play. */
  career?: CareerPorts;
  replayViewer?: ReplayViewerUi;
  /** In-game zoom-out (#1559); absent hides nothing but disables the zoom entry. */
  viewZoom?: ViewZoomUi;
  replays: { share?(id: string): Promise<string>; list(): readonly ReplayDoc[]; /** Full re-simulation; only the final checksum decides, not the build stamp. */ verify(doc: ReplayDoc): ReplayVerdict; remove(id: string): boolean | Promise<boolean>; refresh?(): Promise<void>; source?(): 'account' | 'local'; signedIn?(): boolean; open?(doc: ReplayDoc): void; /** The latest finished match was refused by the store (size or storage limit). */ readonly refused?: boolean };
  admin?: AdminUi;
  /** Achievements reached this page session (memory only); the stats list shows them first from the pause menu. */
  recentUnlocks?: Pick<RecentUnlocks, 'ids'>;
  account?: AccountUi;
  /** The signed-in account's public leaderboard entry (settings controls); absent without the account service. */
  board?: BoardUi;
  /** The public leaderboard (leaderboard screen, rank in the profile header); absent without the account service. */
  leaderboard?: LeaderboardUi;
  /** The public profile read of the player screen (#2325), no account needed; absent without the account service. */
  publicProfiles?: PublicProfilesUi;
  /** The signed-in account's friends and requests (#2326); absent without the account service. */
  friends?: FriendsUi;
  challenges?: ChallengesUi;
  /** Add friend on the online end board (#2326); absent without the account service. */
  friendOffer?: { publicId(): string | null; send(publicId: string): ReturnType<FriendsUi['send']> };
  /** Invite friends (#1703): the profile's invite tab; absent without the account service. */
  referrals?: ReferralUi;
  /** The own rating on the Ranked search; absent without the account service. */
  rating?: RatingPorts;
  /** The server's gold and XP of the active profile while its economy is live, and the gold of results not booked yet; absent without the account service. */
  economy?: EconomyPorts;
  /** App-owned cadence; screens only consume it when the reminder becomes visible. */
  /** The stored stats of a profile plus the running game, as an unsaved copy; null when no game runs for it. */
  statsPreview?: { running(profileId: string): ProfileStats | null };
  accountNudge?: { readonly due: boolean; shown(): void };
  router: ScreenRouter;
  /** Back to the main menu, the play screen or the pause menu; the home title is restored only here (#1664). */
  home: HomeReturn;
  session: SessionView;
  query: SessionQuery;
  actions: UiActions;
  profileActions: ProfileActions;
  screens: ScreenRegistry;
  hasFine: boolean;
  hasCoarse: boolean;
  /** Touch device with an orientation sensor API: "tilt" is selectable as a device (#132) */
  hasTilt: boolean;
  hasGamepadApi: boolean;
  bindingPad: BindingPadPort;
  /** Device facts read live (no cache): every evaluation sees the current keyboard, rotation and gamepad. */
  deviceEnv(): TwoPlayerEnv;
}
