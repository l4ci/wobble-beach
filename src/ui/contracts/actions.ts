import type { WardrobeOpenOptions } from './inventory';
import type { FeedbackRating } from '@wobble/shared/protocol';
import type { ScreenId } from '../../config/screens';
import type { WatchTab } from './live-watch';
import type { InputSelection } from '../../profile/input-selection';
import type { SettingsReturnTarget } from '../settings-return';
import type { Lang } from '../../i18n';
import type { ColorName } from '../../config/color-names';
import type { Profile } from '../../config/types';
import type { Bindings } from '../../config/bindings';
import type { OnboardDraft } from '../screens/onboarding';
import type { ItemSlot } from '../../data/items';
import type { OnlineActions } from './online';
import type { GoalsTab } from '../components/goal-claims';

/** Opener of the profile editor: a direct address (`step1`), a setup screen, or Edit on the own card. */
export type ProfileFrom = 'step1' | 'step2' | 'tour' | 'card';
/** Opener of the leaderboard card: the menu, or a direct address. */
export type LeaderboardFrom = 'menu' | 'direct';
/** What "New profile" (#2888) asks for, and the colour the new wobble gets. */
export interface NewProfile { readonly name: string; readonly country: string; readonly color: ColorName }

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
  showProfile(from: ProfileFrom): void;
  /** The window that adds a profile (#2888), opened from the home profile menu. */
  openNewProfile(): void;
  /** The own profile card (#2325 T4), opened from the home profile menu. */
  showOwnProfile(from?: 'menu' | 'pause'): void;
  /** Goals as a card view; Close returns to `from` and focuses `opener`. Without `tab` it opens where gold waits. */
  showQuests(from: 'menu' | 'pause', opener: HTMLElement, tab?: GoalsTab): void;
  showSettings(): void;
  returnFromSettings(target: SettingsReturnTarget): void;
  openCredits(): void;
  /** Feedback and bug reports (#3096): `from` is the screen the player comes from, `rating` a face already tapped there. */
  openFeedback(from: ScreenId, rating?: FeedbackRating): void;
  /** News overlay on `id`, the newest entry when omitted. */
  openNews(id?: string): void;
  /** Leaderboard card; Back returns to `from` (a direct address returns to the online lobby). Nothing opens without the account service. */
  openLeaderboard(from: LeaderboardFrom): void;
  /** The public profile of `publicId` (#2325), the own one from the own card. */
  openPlayer(publicId: string): void;
  /** The friends list (#2326) through its address; only a signed-in player reaches it. */
  openFriends(): void;
  /** Watch (#3081). `on`: the tab for a way in that names it; else Watch chooses. */
  openReplays(on?: WatchTab): void;
  /** The choice between Ranked Classic and Turbo (#2926). */
  openRankedChoice(): void;
  /** Opens the card of the running playtest (#2982). */
  openPlaytest(): void;
  /** Opens the set-up for two against two on one device (#3000) from a tab of the PLAY panel; from Solo with one person and three bots. */
  openTeam(from: 'solo' | 'local'): void;
  /** The running matches a player may watch (#2895). */
  openWatchList(): void;
  /** Opens the inventory; in purist mode back to the main menu. */
  openInventory(): void;
  openWardrobe(options?: WardrobeOpenOptions): void;
  /** Inventory: move the camera onto the menu figure (`true`) or back (`false`). */
  focusMenuFigure(on: boolean): void;
  /** Toggles purist mode: saves and redraws skins, profile button and main menu at once. */
  setPurist(v: boolean): void;
  /** Changes the language: saves the choice, applies at once to all screens, canvas texts and the page head. Returns true if the language really changed. */
  setLanguage(lang: Lang): Promise<boolean>;
  /** Buys an item for the active profile (deducts gold, saves profile and stats, toasts). */
  buyItem(id: string): boolean | Promise<boolean>;
  resumeGame(): void;
  /** "PLAY" / "RESUME": resume when paused, else start a new match. */
  startMatch(): void;
  /** Repeats the last played mode with its last settings (#3080). False when no mode was played or a match in progress closes it. */
  playAgain(): boolean;
  /** Back to the main menu and reset the running match. */
  toMainMenu(): void;
  /**
   * Gives up the paused local match (#2410): it ends with the score now and the partial reward. `giver` is the side that gives
   * up in a tournament ("Who gives up?"); a bot match takes the human, two players on one device nobody.
   */
  giveUp(giver?: 0 | 1): void;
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
  setCountry(country: string): void;
  setInputs(selection: InputSelection, id?: string | null): void;
  /** The suggestion for a new profile (#2888): a random name, a free colour and the active profile's country. Creates nothing. */
  draft(): NewProfile;
  /** Creates the profile of `draft` and activates it. */
  create(draft: NewProfile): Profile;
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
  /**
   * Inventory: show items on trial on the menu figure (session only, never saved, no ownership needed). One call sets the whole
   * look: each item replaces what the worn skin has in its slot, other slots stay, and a later call starts again from the worn
   * skin. A single item and a set's parts use this one rule (#2610). Balls and colours have their own previews.
   */
  preview(ids: readonly string[]): void;
  /** Inventory: discard the preview; the figure wears the saved skin again. */
  clearPreview(): void;
  /** Inventory: clear a slot (head shape falls back to the default). */
  unequip(slot: ItemSlot): void;
}
