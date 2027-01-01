import type { Daytime } from '../../config/sky';
import type { MovesRules } from '../../config/moves';
import type { FirstMatch } from '../../profile/play-history';
import type { InputSelection } from '../../profile/input-selection';
import type { CustomRules } from '../../config/rules';
import type { Profile, ProfileRef, ProfileStats, Settings, SkinRef } from '../../config/types';
import type { GameAwardView } from '../../profile/economy';
import type { Tournament } from '../../tournament/model';
import type { VisibleFeatures } from '../../profile/features';
import type { CosmeticCategory } from '../../profile/categories';
import type { OnlineView } from '../../config/online-view';

/**
 * The UI's view of the shared game state. Wiring passes the real `Session` object (game/state.ts) through:
 * fields are live and are read and written directly; arrays and objects (`devs`, `playerNames`,
 * `coopProf`, `custom`, `fx`, `tour`) are mutated in place. A new settings field is visible here and in the wiring
 * without change once it is in the Pick below.
 * Invariant (checked in tests/unit/ui/session-view.test.ts): `Session` is assignable to the type. Derived values
 * (target points from `turbo`: config/rules `targetScore`) are never stored alongside, but computed when needed.
 */
export interface SessionView extends Pick<Settings, 'mode' | 'setsMode' | 'turbo' | 'level' | 'playerColor' | 'botColorChoice'
  | 'inputPreferences' | 'bindings' | 'custom' | 'devs' | 'playerNames' | 'coopProf' | 'fx' | 'vibration' | 'touchJump' | 'touchFixed' | 'touchAutoHide' | 'pointSound' | 'tiltSensitivity' | 'purist' | 'lang' | 'newsRead' | 'playCounts' | 'lastPlayedMode' | 'lastPlayTile' | 'padClaims'> {
  profile: Profile | null;
  profiles: Profile[];
  /** Stats per profile id (live). */
  stats: Record<string, ProfileStats>;
  /** A new player's first match (#2160): `due` after onboarding, `playing` during that first match. */
  readonly firstMatch: FirstMatch;
  /** The time of day of the scene; Purist shows noon (`shownDaytime`). */
  readonly daytime: Daytime;
  /** The active numbers of the playtest moves (#3065); null: the standard ones. */
  readonly playtestNumbers: MovesRules | null;
  tour: Tournament;
  /** The bots drawn for the next or running match, by side; the setup shows their looks. */
  readonly botIdentities: readonly ({ readonly skin: SkinRef } | null)[];
  /** Phase before the pause (null if never paused). */
  readonly pausedFrom: string | null;
  /** Award of the last game per side (new tuple per game). */
  readonly lastAwards: readonly [GameAwardView | null, GameAwardView | null];
}

/** Read-only derivations that are not in the `Session` object (match phase, menu mode, blob colours, profile lookup). */
export interface SessionQuery {
  /** Local calendar for acquiring cosmetics; independent of match scenery. */
  itemSeasons?(): readonly import('../../data/seasons').SeasonId[];
  /** Milliseconds until the season's sale ends, from the same local calendar; `undefined` when it is not on sale. */
  itemSeasonRemaining?(id: import('../../data/seasons').SeasonId): number | undefined;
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
  /** The drawn colour of a side; in the menus side 0 is the menu figure in the profile's colour. */
  blobColor(i: number): string;
  /** The colour a side plays in, as the match setup shows it (#2965). */
  sideColor(i: 0 | 1): string;
  /** Wardrobe category of the menu figure's part at a window position (#2934); null beside the figure. */
  figureCategoryAt?(x: number, y: number): CosmeticCategory | null;
  /** Raw bot identity from the prepared or active match (never generates). */
  botName(i: number): string;
}

/** Effective current-match facts; translation belongs to the screen render. */
export interface MatchOverview {
  readonly participants: readonly [MatchParticipant, MatchParticipant];
  readonly maxSets: number;
  /** Points of the set being played, side 0 first (the pause board, #3259). */
  readonly points: readonly [number, number];
  /** Sets won, side 0 first. */
  readonly sets: readonly [number, number];
  readonly speedFactor: number;
  readonly custom: boolean;
  /** Effective custom rules, null while the standard rules apply. */
  readonly customRules: CustomRules | null;
  /** Whether a point was played: before the first one Give up leaves to the menu and counts nothing (#2410). */
  readonly pointPlayed: boolean;
  /** A team match (#3000): it counts nowhere, so Give up asks nothing. */
  readonly team?: boolean;
}
/** How the match ended (#2410): `givenUp` with the side that gave up (null: two players on one device); `winner` null when nobody won. */
export interface MatchEnding {
  readonly givenUp: boolean;
  readonly giver: 0 | 1 | null;
  readonly winner: 0 | 1 | null;
}
/** Confirmed set results; a played match is won by the side with more sets, a given-up one by the side that did not give up. */
export interface MatchScore {
  readonly sets: readonly [number, number];
  /** Finished sets; after a give-up also the set running at that moment, last. */
  readonly setScores: readonly (readonly [number, number])[];
  readonly result: MatchEnding;
  /** Match stats the court paints at the end; the result board repeats them because it covers that area. */
  readonly stats: { readonly longest: number; readonly smashes: readonly [number, number]; readonly faults: readonly [number, number] };
}
export interface MatchParticipant {
  readonly name: string;
  readonly color: string;
  readonly difficulty: number | null;
  /** What the side wears in this match (live); the default look in Purist mode. */
  readonly skin: SkinRef;
}
