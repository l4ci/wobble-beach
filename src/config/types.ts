import type { BallId } from './balls';
import type { ColorName } from '../data/colors';
import type { CustomRules, GameMode } from './rules';
import type { Lang } from '../i18n';
import type { InputPreferences } from '../profile/input-selection';
import type { Bindings } from './bindings';
import type { BotPersonalityId } from './bot-personality';

export type Device = 'auto' | 'mouse' | 'wasd' | 'arrows' | 'touch' | 'tilt' | 'gamepad';
export type TouchJump = 'button' | 'stick';
/** The bot setup's personality choice (#1724): a concrete personality, or Random, drawn anew for every match start. */
export type BotPersonalityChoice = BotPersonalityId | 'random';
/** Profile id, '__active' (= whoever is active at boot) or no profile. */
export type ProfileRef = string | '__active' | null;

/** Gespeicherte Skin-Auswahl: Kopfform-ID plus Teil-IDs; Auflösung in render/skins/registry. */
export interface SkinRef { id: string; parts: string[] }

export interface FxFlags { gimmicks: boolean; clouds: boolean; sun: boolean; sea: boolean; shadows: boolean; particles: boolean; fps: boolean }

/** Sound after a point and at set/match end (#465); `whistle` is the referee whistle, the long-standing default. */
export type PointSoundStyle = 'whistle' | 'bell' | 'bubup';
export const POINT_SOUND_STYLES: readonly PointSoundStyle[] = ['whistle', 'bell', 'bubup'];

/** Count ties use this order; Bot and Online are also the empty-history fallbacks. */
export const PLAY_HISTORY_MODES = ['bot', 'online', '2p', 'tournament', 'bots', 'event'] as const;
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
  /** Gerätweiter Stil des Punkt-/Satzende-Tons. */
  pointSound: PointSoundStyle;
  vibration: boolean;
  /** Sprung per Touch (#131): Extra-Taste (Tipp auf der anderen Hälfte) oder Stick nach oben. Gilt gerätweit. */
  touchJump: TouchJump;
  /** Touch-Steuerung (#344): Stick fest unten links statt schwebend; gerätweit */
  touchFixed: boolean;
  /** Touch-Steuerung (#344): Steuerung nach dem Loslassen ausblenden; gerätweit */
  touchAutoHide: boolean;
  /** Gerätweite Neigungssensibilität (1–10); 5 erhält den bisherigen Verlauf. */
  tiltSensitivity: number;
  /** Puristen-Modus (#81): blendet Skins, Shop, Inventar, Erfolge und Fortschritt lokal aus; Werte laufen weiter. */
  purist: boolean;
  /** Last main-menu account reminder, milliseconds since epoch; 0 = never shown. */
  accountNudgeLastShown: number;
  /** The one-time page-fullscreen offer was shown on this device; absent until then, never synced. */
  fullscreenOffered?: true;
  /** In-game zoom-out (#1559): court size as a factor of Default, 0.5..<1; absent = Default. Device-local; the window may show it higher (`render/view.effectiveCourtZoom`). */
  viewZoom?: number;
  /** News entry ids opened on this device (#509); never synced. */
  newsRead: string[];
  /** Rebound controls (#838): device-local like the input preferences, never synced to a profile or account. */
  bindings: Bindings;
  /** Gewählte Sprache; `null` = der Browser entscheidet (Erkennung in app/). */
  lang: Lang | null;
  fx: FxFlags;
  mode: GameMode;
  /** Actual match starts on this device, including Online and the weekly event; never synced. */
  playCounts: Record<PlayHistoryMode, number>;
  /** Separate from the local setup preference `mode`, which excludes Online and events. */
  lastPlayedMode: PlayHistoryMode | null;
  playerNames: [string, string];
  tourFormat: 'single' | 'double';
  coopProf: [ProfileRef, ProfileRef];
  custom: CustomRules;
  /** Bot personality versus a bot (#1724); Random is the default and is not written, so old saves keep their bytes. */
  botPersonality: BotPersonalityChoice;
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
  /** Geheimerfolg-Zähler, Schlüssel = Erfolgs-ID (sun, turtle, fish, ...). */
  secret: Record<string, number>;
  /** Economy: ganze Zahlen >= 0. Level wird aus `xp` abgeleitet (profile/economy), nie gespeichert. */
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
  /** Highest tier whose gold was claimed, per achievement id (#1406); absent until the first claim, a missing id reads as 0. */
  achClaims?: Record<string, number>;
  /** Career opponents beaten in ladder order (#1725), 0..20 (`data/career`); absent until the first career win, read as 0. Merged by "highest wins". */
  careerStep?: number;
  /** Optional quest payload; preserve opaque future or malformed data and parse before use. */
  quests?: unknown;
}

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
  /** Besessene Item-IDs (Katalog folgt mit dem Shop); unbekannte IDs filtert erst der Katalog. */
  inventory: string[];
}
