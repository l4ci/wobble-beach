import type { PlayTile } from './play-tiles';
import type { BallId } from './balls';
import type { ColorName } from './color-names';
import type { CustomRules, GameMode } from './rules';
import type { Lang } from '../i18n';
import type { Bindings } from './bindings';

export type Device = 'auto' | 'mouse' | 'wasd' | 'arrows' | 'touch' | 'tilt' | 'gamepad';
export type InputDevice = Exclude<Device, 'auto'>;
export interface InputPreferences {
  version: 0 | 1 | 2;
  choices: Record<string, InputDevice[]>;
  /** Local recovery journal; never a cloud document or a source for a deleted identity. */
  recovery: Record<string, InputDevice[]>;
  deleted: string[];
}
export type TouchJump = 'button' | 'stick';
/** Profile id, '__active' (= whoever is active at boot) or no profile. */
export type ProfileRef = string | '__active' | null;

/** Stored skin choice: head-shape id plus part ids; resolved in render/skins/registry. */
export interface SkinRef { id: string; parts: string[] }

export interface FxFlags { gimmicks: boolean; clouds: boolean; sun: boolean; sea: boolean; shadows: boolean; particles: boolean; fps: boolean; screenShake: boolean }

/** Sound after a point and at set/match end (#465); `whistle` is the referee whistle, the long-standing default. */
export type PointSoundStyle = 'whistle' | 'bell' | 'bubup';
export const POINT_SOUND_STYLES: readonly PointSoundStyle[] = ['whistle', 'bell', 'bubup'];
/** Settings that live in the audio module, not on the session: mute and the four volumes. */
export const AUDIO_FIELDS = ['muted', 'volume', 'ambienceVolume', 'uiVolume', 'musicVolume'] as const;
export type AudioField = typeof AUDIO_FIELDS[number];

/** Count ties use this order; Bot and Online are also the empty-history fallbacks. */
/** Appended modes keep old saves valid: the codec reads a missing counter as 0 (`career`, #1839). */
export const PLAY_HISTORY_MODES = ['bot', 'online', '2p', 'tournament', 'bots', 'event', 'career'] as const;
export type PlayHistoryMode = typeof PLAY_HISTORY_MODES[number];

export interface Settings {
  /** Device-local preferences; never part of profile sync. */
  inputPreferences: InputPreferences;
  level: number;
  setsMode: 1 | 3 | 5;
  turbo: boolean;
  devs: [Device, Device];
  playerColor: ColorName | 'random';
  botColorChoice: ColorName | 'random';
  muted: boolean;
  /** Effects volume, integer 0..MAX_VOLUME. */
  volume: number;
  /** Volume of the arena background and the crowd (#2880), integer 0..MAX_VOLUME. */
  ambienceVolume: number;
  /** Menu sound volume (#2299), integer 0..MAX_VOLUME. */
  uiVolume: number;
  /** Menu music volume (#2315), integer 0..MAX_VOLUME; zero plays no music. */
  musicVolume: number;
  /** Device-wide style of the point/set-end sound. */
  pointSound: PointSoundStyle;
  vibration: boolean;
  /** Touch jump (#131): extra button (tap on the other half) or stick up. Device-wide. */
  touchJump: TouchJump;
  /** Touch controls (#344): stick fixed bottom left instead of floating; device-wide */
  touchFixed: boolean;
  /** Touch controls (#344): hide the controls after release; device-wide */
  touchAutoHide: boolean;
  /** Device-wide tilt sensitivity (1–10); 5 keeps the previous curve. */
  tiltSensitivity: number;
  /** Purist mode (#81): hides skins, inventory, achievements and progress locally; values keep counting. */
  purist: boolean;
  /** Last main-menu account reminder, milliseconds since epoch; 0 = never shown. */
  accountNudgeLastShown: number;
  /** The one-time page-fullscreen offer was shown on this device; absent until then, never synced. */
  fullscreenOffered?: true;
  /** In-game zoom-out (#1559): court size as a factor of Default, 0.5..<1; absent = Default. Device-local; the window may show it higher (`render/view.effectiveCourtZoom`). */
  viewZoom?: number;
  /** Nobody may watch the custom online matches this player hosts (#2895); absent: friends may. */
  noSpectators?: true;
  /** Pad side claim (#2571): the pad model name (`Gamepad.id`) per side of a local two-player match. Absent until the first claim; device-local, never synced. */
  padClaims?: readonly [string, string];
  /** News entry ids opened on this device (#509); never synced. */
  newsRead: string[];
  /** Rebound controls (#838): device-local like the input preferences, never synced to a profile or account. */
  bindings: Bindings;
  /** Chosen language; `null` = the browser decides (detection in app/). */
  lang: Lang | null;
  fx: FxFlags;
  mode: GameMode;
  /** Actual match starts on this device, including Online and the weekly event; never synced. */
  playCounts: Record<PlayHistoryMode, number>;
  /** Separate from the local setup preference `mode`, which excludes Online and events. */
  lastPlayedMode: PlayHistoryMode | null;
  /** The PLAY tile of the last started match (#3084), finer than the mode and also set by a Bonus Run; absent in older saves. Device-local, never synced. */
  lastPlayTile?: PlayTile;
  playerNames: [string, string];
  tourFormat: 'single' | 'double';
  coopProf: [ProfileRef, ProfileRef];
  custom: CustomRules;
}

export interface TourPlayerSeed { name: string; color: ColorName; device: Device; profileId: ProfileRef }

export interface Streak { cur: number; best: number }

/** Field merge policies: profile/stats-merge-policies.ts (exhaustive at compile time). */
export interface ProfileStats {
  games: number; wins: number; losses: number; points: number; pointsAgainst: number;
  touches: number; smashes: number; faults: number; longestRally: number;
  botWins: [number, number, number];
  tournaments: number; tournamentWins: number; seconds: number; bestStreak: number; streak: number;
  /** Cumulative active simulation seconds watched in completed bot-vs-bot matches. */
  botWatchSeconds: number;
  shutouts: number; comebacks: number; turboWins: number; bo3Wins: number; cleanWins: number; maxSmashGame: number;
  /** Secret achievement counters, key = achievement id (sun, turtle, fish, ...). */
  secret: Record<string, number>;
  /** Economy: integers >= 0. Level is derived from `xp` (profile/economy), never stored. */
  gold: number; xp: number;
  /** Host side of the invite achievement: random token sent in `hello` (absent until the first online host), never the profile id. */
  inviteToken?: string;
  /** Hashes of guests that joined through this profile's room link, oldest first, capped (profile/stats `LINK_JOIN_CAP`). */
  linkJoins?: string[];
  /** Consecutive bot/online match wins that pay a reward multiplier; absent until the first eligible result, read as 0. Never counts local games or sets. */
  rewardStreak?: number;
  /** Ids of AFK ends already credited (profile/stats `AFK_RECEIPT_CAP`), oldest first: one write with the credit makes it exactly-once. */
  afkReceipts?: string[];
  /** Wins in online matches (game, AFK and forfeit wins, as `wins` counts them); absent until the first one, read as 0. */
  onlineWins?: number;
  /** Lifetime gold paid out as awards, never lowered by spending; absent until the first award after it was introduced, read as 0. */
  goldEarned?: number;
  /** Highest level whose reward was paid (profile/economy `levelRewards`); absent until the first payment, read as 1. */
  rewardLevel?: number;
  /** Receipt of the profile-wide first-win bonus; absent until paid, retained when saves merge. */
  firstWinGold?: true;
  /** Highest tier whose gold was claimed, per achievement id (#1406); absent until the first claim, a missing id reads as 0. */
  achClaims?: Record<string, number>;
  /**
   * Claimed tier of a reported achievement above which this save was paid the lower gold of #2937; a claimed id without an entry was
   * paid the amounts of before. Written by a local claim, read when two saves merge (`reconcileClaimGold`).
   */
  achLowFrom?: Record<string, number>;
  /** Gold the lifetime gold achievement itself paid this profile (#2937): `goldEarned` holds it, the achievement leaves it out. Absent until the first such claim, read as 0. */
  achOwnGold?: number;
  /** Career opponents beaten in ladder order (#1725), 0..20 (`data/career`); absent until the first career win, read as 0. Merged by "highest wins". */
  careerStep?: number;
  /** Most wins in one Bonus Run (#2976); absent until the first win, read as 0. Merged by "highest wins". */
  runBest?: number;
  /** Optional quest payload; preserve opaque future or malformed data and parse before use. */
  quests?: unknown;
}

/** A whole saved look: head shape and parts, colour and ball. A place without a part was empty when it was saved. */
export interface Outfit { skin: SkinRef; color: ColorName; ball: BallId }

export interface Profile {
  id: string;
  name: string;
  color: ColorName;
  device: Device;
  ball: BallId;
  /** Random ball (#577): `ball` stays the concrete current pick; absent until first used, read as off. */
  ballRandom?: true;
  /** Random colour (#577): `color` stays the concrete current pick; absent until first used, read as off. */
  colorRandom?: true;
  ballEquipmentVersion: 2;
  country: string;
  skin: SkinRef;
  /** Owned item ids; only the catalogue filters out unknown ids. */
  inventory: string[];
  /** The player's own outfit sets by slot (#2687), an empty slot in between as null; absent until the first one is saved. */
  outfits?: (Outfit | null)[];
}
