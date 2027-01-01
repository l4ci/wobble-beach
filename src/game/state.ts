import type { RunMatch } from './run-match';
import type { ResumeCountdown } from './resume-countdown';
import type { FirstMatch } from '../profile/play-history';
import { DEFAULT_BALL, type BallId } from '../data/balls';
import type { LivePlayer } from './live-player';
import type { ReplayPlayer } from './replay-player';
import type { BotIdentity } from '../profile/bot-identity';
import type { MovesRules } from '../config/moves';
import { CUSTOM_DEFAULT, type GameMode, type RuleInputs, type TeamRules } from '../config/rules';
import { PAUSE_ABANDON_MS, PAUSE_BUDGET_MS } from '../config/net';
import { UNRATED, type MatchPolicy } from '../config/match-policy';
import { BALL_R0, DEFAULT_MAX_TOUCHES } from '../config/constants';
import { COLORS, type ColorName } from '../data/colors';
import { randomName } from '../data/names';
import type { Daytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import type { FxState } from '../config/fx-state';
import { createHud, type HudState } from './hud-state';
import type { FaceState } from './faces';
import type { TeamLooks } from '../profile/team-look';
import type { TeamSeats } from '../config/team';
import type { ReplayRules } from '../sim/replay';
import { newMatchState } from '../sim/match';
import type { SimEvent } from '../sim/events';
import type { Cosmetics, PauseReason } from '../net/protocol';
import type { Lockstep } from '../net/lockstep';
import type { SwitchChannel } from '../net/switch-channel';
import type { Runner } from '../net/runner';
import type { Rng, SeededRng } from '../sim/rng';
import type { InputFrame, MatchState, Phase, Side } from '../sim/types';
import { defaultSkinRef } from '../config/skin';
import { createCameraState, type CameraState } from './camera';
import { defaultSettings } from '../storage/settings-codec';
import { CLASSIC_PAIR, type BotPersonalityId } from '../config/bot-personality';
import type { AudioField, Device, Settings, SkinRef, Profile, ProfileStats, Streak } from '../config/types';
import type { GameAwardView } from '../profile/economy';
import { newTournament, type Tournament } from '../tournament/model';
import { createReactions, type Reactions } from './reactions';
import type { PauseControl } from './online-control';
import { afkView, createAfkProtocol, type AfkProtocol } from './afk-machine';
import type { AfkSideView } from './online-afk';
import { createOnlineTerminal, type AfkEndView, type OnlineTerminal, type ScoredDeparture } from './online-terminal';
import type { TickDeps } from './session';
import type { ReplayRecorder } from './replay-recorder';
import type { OnlineConnPhase, OnlineEndReason, OnlineFailure, OnlinePhase, OnlineReach, OnlineView, TurnRefusal } from '../config/online-view';
import type { RankedMode, Spectators, WeeklyEventDescriptor } from '@wobble/shared/protocol';

export type { OnlineConnPhase, OnlineFailure, OnlinePhase };

/** Pause forfeits count W/L only; scored departures carry a separate current-score outcome. */
export type OnlineEnd = OnlineEndReason;
/** The way to the other side, before and after a match. Written only through `OnlineMatch.conn` (game/online-conn.ts); the screens `online-lobby` and `online-status` show it. */
export interface OnlineConn {
  phase: OnlineConnPhase;
  role: 'host' | 'guest' | null;
  /** Room code; '' until the server made the room. */
  code: string;
  /** Friend-challenge reservation; the code stays transport-only. */
  privateRoom?: boolean;
  /** The host of a room with a code: a guest is there and the link is not open yet (#3248). */
  arriving?: boolean;
  error: OnlineFailure | null;
  /** Why this attempt got no relay, null when none was refused; STUN remains available. */
  turnUnavailable?: TurnRefusal | null;
  /** Type of the local ICE candidate in use (`PairType`), null until known. */
  pairType: string | null;
  /** After a match: whether this side asked for a rematch (the other side's ask only shows as the start). */
  rematch: { mine: boolean };
  /** Quick match: the opponent is found by the server, not by a code; `waiting` then means searching. */
  quick: boolean;
  /** Quick match, 20 s after the first click and until it ends: the search offers a shared link and a bot match. */
  alternatives: boolean;
  /** Quick match: the player plays the bot while the search goes on; a match found shows a bar instead of starting. */
  background: boolean;
  /** Background search, match found: whole seconds left to accept it; null otherwise. */
  acceptLeft: number | null;
  /** The rules of this attempt (#1437): `RANKED` from `api.ranked()` until the next reset, `UNRATED` otherwise. */
  policy: MatchPolicy;
  /** The ranked mode the server named for this attempt (#2926); null in any other match and on a server with one ranked mode. */
  rankedMode: RankedMode | null;
  /** This search waits, and the server says that somebody waits in the other ranked mode (#2926). */
  otherWaits: boolean;
  /** A guest whose host is away and was sent a message (#3210). */
  hostAway: boolean;
  /** The monotonic `now()` a rated search began at; 0 otherwise. */
  searchSince: number;
}

/**
 * What outlives one online match (written by game/online-match.ts and its `conn` sub-module, game/online-conn.ts): the server
 * view, the way to the other side, and the found opponent's rules and looks, which `preview` sets before the start and the end
 * screen still shows after it. `freshOnlineConnection` is the one definition of its initial values.
 */
export interface OnlineConnectionFields {
  /** The client's view of the online server (`OnlineView.reach`); written only through `OnlineMatch.setReach`. */
  reach: OnlineReach;
  playlist: WeeklyEventDescriptor | null;
  /** The side this device plays on the net (0 = host). Its own controls always drive side 0 locally, `controls()[0]`. */
  side: Side;
  rules: RuleInputs;
  /** Who may watch the match, when its host was asked (#2895); no rule of the match. */
  spectators?: Spectators;
  /** `[host, guest]`, as in `HandshakeResult`. */
  cosmetics: [Cosmetics, Cosmetics];
  /** Mode to return to; 'online' is never saved (settings). */
  prevMode: GameMode;
  conn: OnlineConn;
}

/**
 * Every field of one online match: none may survive it. `freshOnlineMatch` is the one definition of their initial values;
 * `startOnline` and `leaveOnline` assign from it, so a field added here is reset at every start and leave.
 */
export interface OnlineMatchFields {
  phase: OnlinePhase;
  /** The four players of a match of two against two (#3000); null in every other match. */
  team: Extract<MatchVariant, { kind: 'team' }> | null;
  endReason: OnlineEnd | null;
  /** What to tell the player when the match ended abnormally; '' otherwise. */
  message: string;
  /** Simulation rng of the running match: seeded from the handshake, never `mathRng`. */
  rng: SeededRng | null;
  runner: Runner | null;
  /** The host's tick wiring of the current tick: the runner samples and reports through it. */
  tickDeps: TickDeps | null;
  /** The match ends, before its result is paid: from here on no page takes it up again (#2964). */
  onEnd: (() => void) | null;
  /** First checkpoint tick at or after the tick the sim reached `over`, null before. The result counts once the checkpoints up to it agree. */
  settleAt: number | null;
  /** Events of the deciding tick held back until the result is verified (game over → statistics). */
  held: SimEvent[];
  /** Checksums of the last checkpoints (tick → sum) of the running match; the debug hook compares them across peers. */
  checkpoints: Map<number, number>;
  /** The runner's line to the other side, exchanged by a reconnect. */
  channel: SwitchChannel | null;
  lockstep: Lockstep | null;
  /** Ticks between sampling and running a frame (from the handshake). */
  delay: number;
  /** Seed and build id of the running match: what the input log needs besides the rules and the frames. */
  seed: number;
  /** The host's opening light. The input log keeps this even after the set changes. */
  daytime: Daytime;
  seasons: SeasonId[];
  build: string;
  /** Monotonic milliseconds, injected: the deadlines run on it and are judged at the next tick. */
  now: () => number;
  present: () => boolean;
  peerGone: () => boolean;
  /** Who has paused: this side (`local`) and/or the other (`remote`). */
  control: PauseControl | null;
  connectionAlive: boolean;
  /** The AFK clocks and the open settlement (`afk-machine.ts`); written only through `afkStep`. */
  afkProtocol: AfkProtocol;
  /** What the screen shows of the inactivity clock, per side `[host, guest]`. */
  afk: [AfkSideView, AfkSideView];
  /** The one gate every end passes (`online-terminal.ts`). */
  terminal: OnlineTerminal;
  /** The agreed AFK end for the end screen; null for every other ending. */
  afkEnd: AfkEndView | null;
  departureEnd: OnlineView['departureEnd'];
  /** The rating step of a ranked match once its ticket closed (#1424); null before. */
  rating: OnlineView['rating'];
  departure: ScoredDeparture | null;
  forfeitWinner: Side | null;
  forfeitRecorded: boolean;
  pauseLocal: PauseReason | null;
  pauseRemote: PauseReason | null;
  /** `now()` of the first pause of the pair, null while nobody is paused. */
  pauseSince: number | null;
  /** `now()` of the lost link, null while there is one. */
  reconnectSince: number | null;
  reconnectWindow: number;
  /** `now()` of the last message of the other side, and when it went silent before the present loss of the link. */
  heardAt: number;
  goneSince: number;
  /** The other side's page lost the match and asked for its inputs on this link (#2964); it is back once the pause control says so. */
  returning: boolean;
  /** This is the returned page and the other side has not answered yet: its window is already what is left. */
  returned: boolean;
  /** Milliseconds each side `[host, guest]` was away with a closed page; they shorten its next reconnect window. */
  away: [number, number];
  /** Whole seconds left of the reconnect window; what the screen shows. */
  reconnectLeft: number;
  /** Stops listening for the control messages (pause, resume, leave, sync). */
  stopControl: (() => void) | null;
  /** `now()` of the last resend a `sync` caused; a `sync` within `SYNC_RESEND_MS` of it waits in `syncPending` (latest wins). */
  syncAt: number;
  syncPending: { from: number; checkpointsFrom: number } | null;
  /** `now()` when this side settled `over`; null before. Bounds how long the ended match still answers a `sync`. */
  settledAt: number | null;
  /** The peer said it settled `over` too: it has every checkpoint of ours, so a dropped link needs no relink. */
  peerSettled: boolean;
}

/**
 * Online state (game/online-match.ts and its `conn` sub-module (game/online-conn.ts) write every field; the service reaches it
 * only through OnlineMatch). Created once, mutated in place. The handshake rules live here and never touch the
 * local `turbo`/`setsMode`/`custom`/`level`, so the local settings survive the match (`rules()` reads this in mode 'online').
 */
export interface OnlineState extends OnlineConnectionFields, OnlineMatchFields {
  /** Derived from `control` on every read, so they never go stale between ticks. Getters on the real state; plain data in test fixtures. */
  readonly canEndPause: boolean;
  readonly pauseLeft: number;
  readonly pauseHeld: boolean;
  readonly pauseBudgetLeft: [number, number];
}

const idleClock = (): number => 0;
const alwaysPresent = (): boolean => true;
const neverGone = (): boolean => false;

export function freshOnlineConnection(): OnlineConnectionFields {
  const cos = (): Cosmetics => ({ ball: DEFAULT_BALL, name: '', color: 'Orange', skin: { ...defaultSkinRef() }, country: 'XX', level: null });
  return {
    reach: 'ok', playlist: null, side: 0, rules: { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, cosmetics: [cos(), cos()], prevMode: 'bot',
    conn: { phase: 'idle', role: null, code: '', privateRoom: false, arriving: false, error: null, turnUnavailable: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, rankedMode: null, otherWaits: false, searchSince: 0, hostAway: false },
  };
}

export function freshOnlineMatch(): OnlineMatchFields {
  const afkProtocol = createAfkProtocol();
  return {
    phase: 'idle', team: null, endReason: null, message: '', rng: null, runner: null, tickDeps: null, onEnd: null, settleAt: null, held: [], checkpoints: new Map(),
    channel: null, lockstep: null, delay: 0, seed: 0, daytime: 'noon', seasons: [], build: '', now: idleClock, present: alwaysPresent, peerGone: neverGone,
    control: null, connectionAlive: false, afkProtocol, afk: afkView(afkProtocol), terminal: createOnlineTerminal(), afkEnd: null, departureEnd: null, rating: null, departure: null, forfeitWinner: null, forfeitRecorded: false,
    pauseLocal: null, pauseRemote: null, pauseSince: null, reconnectSince: null, reconnectWindow: 60_000, heardAt: 0, goneSince: 0, returning: false, returned: false, away: [0, 0], reconnectLeft: 0, stopControl: null,
    syncAt: -Infinity, syncPending: null, settledAt: null, peerSettled: false,
  };
}

export function createOnlineState(): OnlineState {
  return {
    ...freshOnlineConnection(),
    ...freshOnlineMatch(),
    get canEndPause() { return this.control?.canEnd ?? false; },
    get pauseLeft() { return this.control?.left ?? PAUSE_ABANDON_MS / 1000; },
    get pauseHeld() { return this.control?.held ?? false; },
    get pauseBudgetLeft() { return (this.control?.accounts ?? [{ used: 0, elapsed: 0 }, { used: 0, elapsed: 0 }]).map(a => Math.max(0, Math.ceil((PAUSE_BUDGET_MS - a.used - a.elapsed) / 1000))) as [number, number]; },
  };
}

/** A trial of numbers an admin typed (#3065): the match `plays` them or the active ones, on this device only, and settles nothing. */
export interface TrialMatch { readonly typed: MovesRules; readonly now: MovesRules; readonly plays: 'typed' | 'now' }
/**
 * The transient context of a local bot match (#1824), set by `selectWeeklyEvent` or `selectCareer` and cleared by `clearMatchVariant`.
 * `event`: the captured weekly-event rules (#1586) with the chosen event bot level, separate from the saved level. `career`: the id of
 * the career opponent (#1725, `data/career`), whose record supplies level, personality, rules, name and look. `playtest` (#2982): a match with
 * the moves under test and the chosen bot level; it pays gold and XP and counts for nothing else.
 * `run` (#2976): one match of a Bonus Run with its rules and rival. `team` (#3000): two against two, with who plays each place and the level of the bots.
 */
export type MatchVariant =
  | { readonly kind: 'event'; readonly event: WeeklyEventDescriptor; readonly level: number }
  | { readonly kind: 'career'; readonly opponent: string }
  | { readonly kind: 'playtest'; readonly level: number; readonly moves: MovesRules; readonly trial?: TrialMatch }
  | ({ readonly kind: 'run' } & RunMatch)
  | { readonly kind: 'team'; readonly bots: TeamRules['bots']; readonly level: number; readonly looks?: TeamLooks; readonly seats?: TeamSeats; /** The tab of the PLAY panel it was started from. */ readonly from?: 'solo' | 'local' };

/** #2715: a side whose saved pad was absent at the start plays `played`; `chosen` is the saved device it stands in for. */
export interface PadStandIn { chosen: Device; played: Device }
/** The device choice to save (#2715): a side still on its pad stand-in keeps its saved device; a device picked since then counts. */
export function chosenDevices(s: Pick<Session, 'devs' | 'padStandIn'>): [Device, Device] {
  const side = (i: 0 | 1): Device => { const x = s.padStandIn[i]; return x && s.devs[i] === x.played ? x.chosen : s.devs[i]; };
  return [side(0), side(1)];
}
/** Puts the device choice back in `devs` once no match plays on a stand-in (#2715). */
export function restoreDeviceChoice(s: Session): void {
  [s.devs[0], s.devs[1]] = chosenDevices(s);
  s.padStandIn = [null, null];
}

/**
 * All mutable game state. Objects/arrays held by screens, render and input (`match`, `fxState`, `hud`, `tour`,
 * `devs`, `playerNames`, `fx`, `streaks`, `resolvedColor`) are created once and only mutated in place.
 * Reassignable fields (`custom`, `coopProf`, `profiles`, `profile`, ...) must be read live from `app.session`.
 */
export interface Session extends Omit<Settings, AudioField | 'tourFormat'> {
  /** What this bot match plays instead of the ordinary settings (#1824): a weekly event or a career opponent, never both; never persisted. */
  matchVariant: MatchVariant | null;
  /** The numbers of the moves an admin made active (#3065), as this device knows them; null: the standard ones. The next playtest match uses them. */
  playtestNumbers: MovesRules | null;
  /**
   * The rules a continued match plays by (#2407): the stored ones of the match, never the live settings, which may have changed since
   * the match started. Set by `adoptOpenMatch`, cleared by every new match and by leaving to the menu; null in every other match.
   */
  resumedRules: ReplayRules | null;
  /** The seasons a continued match started in (#2950), as its replay keeps them; set and cleared with `resumedRules`. */
  resumedSeasons: readonly SeasonId[] | null;
  /** Per side, the saved device a pad fallback replaced for this match (#2715); never persisted, see `chosenDevices`. */
  padStandIn: [PadStandIn | null, PadStandIn | null];
  /**
   * A new player's first match (#2160), never persisted: `due` once onboarding created the profile in this page session,
   * `playing` from that first match start, null again from the next start.
   */
  firstMatch: FirstMatch;
  /** Ephemeral actual-start identity for semantic result announcements; never part of sim snapshots or saves. */
  matchIdentity: number;
  /** Economy multiplier captured at this match start, independent of later clock changes. */
  weekendFactor: number;
  /** Emoji reaction gate and bubbles per match side. Presentation only: never part of the sim, checksums or replays. */
  reactions: Reactions;
  /** Active rally seconds already credited to the bot-match viewer. */
  botWatchRecordedSeconds: number;
  /** Per side: any input frame with intent since the match began (local play only). A side that never shows one is idle (#1048). */
  inputSeen: [boolean, boolean];
  localRng: SeededRng | null;
  replayRecorder: ReplayRecorder | null;
  /** The open server ticket of a signed-in bot match (#1346): its id and the frame pair of every tick that ran the sim. Null without a ticket. */
  ticketLog: { id: string; frames: [InputFrame, InputFrame][] } | null;
  replayPlayer: ReplayPlayer | LivePlayer | null;
  /** Live court zoom while the zoom bar is open (#1559), not yet saved; null = the bar is closed. Presentation only. */
  viewZoomPreview: number | null;
  // The stored fields come from `Settings`; mute and the volumes (`AudioField`) live in the audio module, `tourFormat` on `tour` (D28).
  /** Player level per side, set at newGame from the side's profile; null = guest or bot. Not saved. */
  playerLevels: [number | null, number | null];
  /** Country code per side, captured like `playerLevels`; null = guest or bot. Not saved. */
  playerCountries: [string | null, string | null];
  /** Match-local cosmetics; prepared at deliberate setup entry, adopted by the first successful start. */
  botIdentities: [BotIdentity | null, BotIdentity | null];
  botsPrepared: boolean;
  /** Attract match behind onboarding (#1240): a scenery bots match that writes nothing; `prevMode` is the saved mode it replaced. */
  attract: { prevMode: GameMode } | null;
  /** Award of the last game per side for the game-over overlay; null = side without profile/award. A NEW tuple per game (reference comparison). Not saved. */
  lastAwards: [GameAwardView | null, GameAwardView | null];
  /**
   * The running (or last) local match ended by a give-up (#2410); null otherwise. `giver` is the side that gave up: the human in a
   * bot match, the named player in a tournament, null for two players on one device (nobody wins). Reset by `newGame` and the menu.
   */
  giveUp: { giver: Side | null } | null;
  resolvedColor: [ColorName | null, ColorName | null];
  /** The concrete personality pair of the running (or last) local match (#1724), set at its start; never `random`. */
  personality: readonly [BotPersonalityId, BotPersonalityId];
  /**
   * Random draws for the next two match starts (#1724): the first feeds the start now, the second the spare ticket asked ahead
   * for the start after it. A start with a bot consumes the first and queues a new draw. Not saved.
   */
  personalityDraws: [readonly [BotPersonalityId, BotPersonalityId], readonly [BotPersonalityId, BotPersonalityId]];
  /** Match-start equipment in canonical side order; never simulation state. */
  ballBySide: [BallId, BallId];
  /** Legacy globals BALL_R / MAX_TOUCHES for render and scene hit tests, set by applyCustomRules(). The sim reads them from `matchConfig`, never from here. */
  ballR: number;
  maxTouches: number;
  pausedFrom: Phase | null;
  /** 3, 2, 1 before a paused match goes on (#2966); null at any other time. Presentation: never part of the match, its replay or a save. */
  resume: ResumeCountdown | null;
  /** A match keeps one arena through every set. Menus and onboarding use the original beach. */
  arena?: import('../config/arenas').Arena;
  /** Time of day of the running set; noon (legacy look) in menu and setup. Not saved. */
  daytime: Daytime;
  /** A single entry means the light is fixed. */
  setDaytimes: Daytime[];
  /** Test hook (`__wbDebug.pinDaytime`): fixed time of day instead of random. Not saved. */
  daytimePin: Daytime | null;
  streaks: Record<number, Streak>;
  tour: Tournament;
  profile: Profile | null;
  profiles: Profile[];
  /** Stats per profile id; filled from the repository at boot(). */
  stats: Record<string, ProfileStats>;
  match: MatchState;
  fxState: FxState;
  hud: HudState;
  /** Blob face per side, derived from sim events (effects-bridge). Mutated in place. */
  faces: [FaceState, FaceState];
  /** Faces of places 2 and 3; only a team match (#3000) shows them. */
  mateFaces: [FaceState, FaceState];
  /** Skin per side, assigned at game start from the side's profile (game/skins). Mutated in place. */
  skins: [SkinRef, SkinRef];
  /** Camera (target, current, tween); the loop advances it, `app/` copies the current value to `view` before drawing. Only the menu uses it. */
  camera: CameraState;
  online: OnlineState;
}

export interface UiState { menuMode: 'start' | 'pause'; /** Tilt permission denied (iOS): every device takeover and display resolves 'tilt' to 'touch'. Not saved. */ tiltDenied: boolean }

export interface AppState { session: Session; ui: UiState }

export interface AppInit {
  rng: Rng;
  createFxState: () => FxState;
}

const neutralFace = (): FaceState => ({ kind: 'neutral', framesLeft: 0 });
export function createAppState({ rng, createFxState }: AppInit): AppState {
  const rand = () => rng.next();
  const { muted: _muted, volume: _volume, ambienceVolume: _ambienceVolume, uiVolume: _uiVolume, musicVolume: _musicVolume, tourFormat, ...saved } = defaultSettings();   // single source of the defaults (storage/settings-codec)
  const session: Session = {
    ...saved,
    matchVariant: null, playtestNumbers: null, resumedRules: null, resumedSeasons: null, padStandIn: [null, null], firstMatch: null,
    matchIdentity: 0, weekendFactor: 1, reactions: createReactions(), botWatchRecordedSeconds: 0, inputSeen: [false, false], localRng: null, replayRecorder: null, ticketLog: null, replayPlayer: null, viewZoomPreview: null,
    playerNames: [randomName(rand), randomName(rand)],   // random, nerdy player names instead of ''
    playerLevels: [null, null],
    playerCountries: [null, null],
    botIdentities: [null, null], botsPrepared: false, attract: null,
    lastAwards: [null, null], giveUp: null,
    resolvedColor: [null, null],
    personality: CLASSIC_PAIR, personalityDraws: [CLASSIC_PAIR, CLASSIC_PAIR],
    ballBySide: [DEFAULT_BALL, DEFAULT_BALL],
    ballR: BALL_R0,
    maxTouches: DEFAULT_MAX_TOUCHES,
    pausedFrom: null, resume: null,
    daytime: 'noon',
    setDaytimes: ['noon'],
    daytimePin: null,
    streaks: {},   // win streak per level; filled from the repository at boot() so the render path reads synchronously
    tour: newTournament(tourFormat),
    profile: null,
    profiles: [],
    stats: {},
    // match state (physics, rules, bots) lives in src/sim; decor state (particles, confetti, ...) in src/fx
    match: newMatchState([[COLORS.Orange[0], COLORS.Orange[1]], [COLORS.Blau[0], COLORS.Blau[1]]], ['Du', 'Bot']),
    fxState: createFxState(),
    hud: createHud(),
    faces: [neutralFace(), neutralFace()],
    mateFaces: [neutralFace(), neutralFace()],
    skins: [defaultSkinRef(), defaultSkinRef()],
    camera: createCameraState(),
    online: createOnlineState(),
  };
  return { session, ui: { menuMode: 'start', tiltDenied: false } };
}
