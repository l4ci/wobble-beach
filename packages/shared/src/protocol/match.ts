/**
 * Match tickets and verified results (#1078, slice 2). The server issues a ticket (seed, rules, version) before a match;
 * the client later submits only its input log and the claimed final checksum. Everything else the verifier uses comes from
 * the stored ticket. Dark until the server env `MATCH_VERIFY=1` is set.
 */
import { isBracketId } from './tournament';
import { WEEKEND_BONUS_FACTOR, isEventPlaylist, type EventPlaylist } from '../weekly-event';
import { isRankedMode, type RankedMode } from './rating';
import { CUSTOM_DEFAULT, isCustomShape, type CustomRules } from '../custom-rules';

/** Match route errors and their HTTP responses. The wire codes stay stable across client and server. */
export const MATCH_ERROR_CODES = {
  invalidTicket: { error: 'invalid-ticket', status: 400 },
  versionMismatch: { error: 'version-mismatch', status: 409 },
  careerUnavailable: { error: 'career-unavailable', status: 400 },
  eventUnavailable: { error: 'event-unavailable', status: 400 },
  unknownProfile: { error: 'unknown-profile', status: 400 },
  unknownBracket: { error: 'unknown-bracket', status: 400 },
  careerLocked: { error: 'career-locked', status: 400 },
  tooManyTickets: { error: 'too-many-tickets', status: 429 },
  invalidPassRequest: { error: 'invalid-pass-request', status: 400 },
  invalidJoin: { error: 'invalid-join', status: 400 },
  notFound: { error: 'not-found', status: 404 },
  ticketTaken: { error: 'ticket-taken', status: 409 },
  sameAccount: { error: 'same-account', status: 409 },
  ticketExpired: { error: 'ticket-expired', status: 410 },
  ticketVoid: { error: 'ticket-void', status: 409 },
  ticketUnjoined: { error: 'ticket-unjoined', status: 409 },
  ticketUsed: { error: 'ticket-used', status: 409 },
  verifierTimeout: { error: 'verifier-timeout', status: 503, retryAfter: '30' },
  verifierBusy: { error: 'verifier-busy', status: 503, retryAfter: '5' },
  invalidLog: { error: 'invalid-log', status: 400 },
  logTooLarge: { error: 'log-too-large', status: 413 },
  logTooLong: { error: 'log-too-long', status: 413 },
  invalidCheckpoint: { error: 'invalid-checkpoint', status: 400 },
  ticketNotOnline: { error: 'ticket-not-online', status: 409 },
  ticketClosed: { error: 'ticket-closed', status: 409 },
  checkpointRegress: { error: 'checkpoint-regress', status: 409 },
  checkpointConflict: { error: 'checkpoint-conflict', status: 409 },
  checkpointPastEnd: { error: 'checkpoint-past-end', status: 409 },
  checkpointAhead: { error: 'checkpoint-ahead', status: 422 },
  invalidPublicIdCheck: { error: 'invalid-public-id-check', status: 400 },
  /** A release of a ticket whose match has started (#2706): a started match counts, won or lost. */
  ticketStarted: { error: 'ticket-started', status: 409 },
  /** A start mark or release of an online ticket: its join and checkpoints tell the server instead (#2706). */
  ticketOnline: { error: 'ticket-online', status: 409 },
  /** A match of a Bonus Run that does not follow from the matches the server has checked (#3118). `reason`: the number of the match the run goes on from; absent when the run is over. */
  runOrder: { error: 'run-order', status: 409 },
} as const;

/** `bots` (bot against bot) is not a ticket mode: it settles nothing. */
export const MATCH_TICKET_MODES = ['bot', '2p', 'tournament', 'online'] as const;
export type MatchTicketMode = typeof MATCH_TICKET_MODES[number];

/** An offline-started match may upload within 24 hours of its ticket; the give-up of a bot match also later (#2683). */
export const MATCH_TICKET_TTL_MS = 24 * 60 * 60 * 1000;
/** UTF-8 bytes of a submitted input body. */
export const MATCH_LOG_BYTES = 1_048_576;
/** Longest log in frames; equals `MAX_TICKS` of the input body grammar (a unit test pins it). */
export const MATCH_LOG_TICKS = 648_000;
/** Body limit of the submit route: the log plus the JSON envelope. */
export const MATCH_BODY_LIMIT = MATCH_LOG_BYTES + 8192;
/** Body limit of the issue and join routes: a few hundred bytes of rules and ids. */
export const MATCH_TICKET_BODY_LIMIT = 4096;
/**
 * The client's scene clock at match start (`session.ts` keeps it; it shifts the bot reaction phase and the idle ball bob).
 * Bounded so the sim's frame counter stays a 31-bit integer through the longest log.
 */
export const MATCH_MAX_INITIAL_FRAME = 2 ** 31 - 1 - MATCH_LOG_TICKS;

/** Custom-mode fields (`CUSTOM_FIELDS`); the server checks every value against the allowed choices. A late field may be absent in a request or ticket from before #1691 to #1698: it is the default. */
export type MatchCustomRules = CustomRules;
/** Rules a ticket request names (no `level`, no ball or touch overrides). */
/** The numbers of the playtest moves (#2982) a match carries (#3063). Meaning, standard value and range of each: `src/config/moves.ts`. */
export const MOVE_NUMBER_NAMES = ['crouchHeight', 'crouchBall', 'crouchRun', 'spikePower', 'spikeWeak', 'spikeWindow', 'spikeCooldown', 'spikeMinAir', 'diveLength', 'diveTicks', 'diveRecovery'] as const;
export type MoveNumbers = { readonly [K in typeof MOVE_NUMBER_NAMES[number]]: number };
/** `1`: the fixed numbers of 0.38.0. From version 2 on the rules carry every number, also those at their standard value: a new standard must not change a recorded match. */
export type MatchMovesRules = 1 | (MoveNumbers & { readonly v: 2 });
/** `moves` is absent in every match without the playtest moves. */
/** Which match of a Bonus Run it is (#2976), and the bonuses in it. The shape only: the ticket route checks them against the match rules (`isRunRules`). */
export interface MatchRunRules { /** 2 only after match 18 (#3094). */ v: 1 | 2; step: number; picks: readonly string[]; /** Where it is played (#3099); clients before it send none. */ arena?: string; /** The card the match pays (#3093). Servers before it refuse the field. */ card?: 'gold' | 'xp' }
/**
 * The line-up of a local match of two against two (#3327), as the client's `TeamRules`: version of its rules, which of the four places a
 * bot plays, and the place of the ticket's profile; everybody else there is a guest. Servers before it drop the field, so their ticket does not fit the request.
 */
export interface MatchTeamRules { v: number; bots: readonly [boolean, boolean, boolean, boolean]; /** Always there on the wire. */ own?: 0 | 1 | 2 | 3 }
export interface MatchRequestRules { mode: MatchTicketMode; custom: MatchCustomRules; turbo: boolean; setsMode: 1 | 3 | 5; moves?: MatchMovesRules; run?: MatchRunRules; team?: MatchTeamRules }
/**
 * A bot personality (#1724), as the client's `BotPersonalityId` (`src/config/bot-personality.ts`): the wire contract cannot import
 * the client. The shape guards accept any short id; the ticket route refuses an id the canonical boundary does not know.
 */
export type MatchBotPersonality = 'classic' | 'wall' | 'smasher' | 'lobber' | 'trickster' | 'sprinter';
/** Rules as the server stores and the verifier replays them. `personality` per side; absent (tickets from before #1724, online) plays `classic`. */
export interface MatchStoredRules extends MatchRequestRules { level: number; personality?: [MatchBotPersonality, MatchBotPersonality]; run?: MatchRunRules & { /** `runSeed` of the request; the server keeps it and never sends it. */ seed?: number } }

/**
 * What a seat claims at match start (design note: "owned loadout and quest-period IDs"), fixed before the outcome is known.
 * The server checks shape and size only and stores it as DECLARED, unverified: slice 4 compares it with the server's
 * inventory and quest calendar at settlement. Never changed after issue/join.
 */
export interface MatchDeclaredLoadout {
  /** Head shape id (`SkinRef.id`). */
  skin: string;
  /** Equipped part item ids (`SkinRef.parts`), at most `MATCH_DECLARED_MAX_PARTS`. */
  parts: string[];
  color: string;
  ball: string;
}
/** The quest periods the seat's progress would count towards: day keys (`YYYY-MM-DD`) of the daily and the weekly period. */
export interface MatchDeclaredQuestPeriod { daily: string; weekly: string }
export interface MatchDeclared { loadout: MatchDeclaredLoadout; questPeriod: MatchDeclaredQuestPeriod }
export const MATCH_DECLARED_MAX_PARTS = 16;

export interface MatchTicketRequest {
  version: string;
  declared: MatchDeclared;
  mode: MatchTicketMode;
  rules: MatchRequestRules;
  level?: number;
  /** The bot personality per side (#1724), concrete (a random choice is resolved before the request); absent = `classic`. Ignored online. */
  personality?: [MatchBotPersonality, MatchBotPersonality];
  initialFrame?: number;
  /** Must name a live profile of the account's synced collection, else `400 unknown-profile`. */
  profileId?: string;
  /**
   * Local two-player and tournament only (#1346), in place of `profileId`: the profile of the issuing account on each side, null
   * for a guest. At least one side names a profile, never the same one on both. Each named profile must be a live profile of
   * the account's synced collection, else `400 unknown-profile`. The ledger books each named side.
   */
  profiles?: [string | null, string | null];
  /** The side-1 claim (loadout, quest period): present exactly when `profiles[1]` names a profile; `declared` is side 0's. */
  declared1?: MatchDeclared;
  /**
   * The server-issued bracket of a tournament ticket (#1497, `POST /account/tournaments/brackets`): required for mode `tournament`,
   * forbidden otherwise. It must be an unpaid bracket of the issuing account, else `400 unknown-bracket`.
   */
  bracketId?: string;
  /**
   * The weekly event the match plays (#1586), bot and online only: the server admits it only while it runs at server time and
   * only with exactly its rules (Turbo off, one set), else `400 event-unavailable`. The event quest W15 counts only such a ticket.
   */
  event?: EventPlaylist;
  /**
   * The career opponent the match plays (#1725), bot only, with `profileId`, never with `event`: its id in the client's ladder (`src/data/career.ts`).
   * The server admits the next opponent of the profile's career step and every beaten one, only with exactly the opponent's
   * level, personality (`['classic', <its own>]`) and rules (Turbo off, one set); a locked opponent answers `400 career-locked`,
   * an unknown one or other rules `400 career-unavailable`.
   */
  career?: string;
  /**
   * The run a match of a Bonus Run belongs to (#3118): its seed, from which its offers and rivals follow. The server then takes the
   * match only as the next one of that run, else `409 run-order`. Servers before it ignore the field.
   */
  runSeed?: number;
}
export interface MatchTicket {
  id: string;
  side: 0 | 1;
  mode: MatchTicketMode;
  /**
   * The match seed of an online ticket. A local ticket never carries it (#2706): its seed comes only in the answer to its start
   * mark (`MatchStartReply`), so no log of it can exist before the server saw the match start.
   */
  seed?: number;
  rules: MatchStoredRules;
  initialFrame: number;
  version: string;
  /** Issue-time estimate for the client; the server books the UTC factor at ticket close. Absent on older servers. */
  weekendFactor?: number;
  /** Milliseconds. */
  expiresAt: number;
  /** The requesting seat's own declared claim, as stored. */
  declared: MatchDeclared;
  /** The event the server admitted the ticket to (#1586); absent for any other ticket and from servers before it. */
  event?: EventPlaylist;
  /** The career opponent the server admitted the ticket for (#1725); absent for any other ticket and from servers before it. */
  career?: string;
}
/**
 * The rules of every ranked ticket: what quick match plays online (the client's `QUICK_RULES` with the default custom rules).
 * The level is written out because the wire contract cannot import the client; a server test pins it to `ONLINE_LEVEL`.
 */
export const RANKED_RULES: MatchStoredRules = {
  mode: 'online', turbo: false, setsMode: 1, level: 1,
  custom: { ...CUSTOM_DEFAULT },
};
/** The rules of a ranked ticket of `mode` (#2926): Turbo differs from Classic only in the Turbo rule. */
export const rankedRules = (mode: RankedMode): MatchStoredRules => ({ ...RANKED_RULES, turbo: mode === 'turbo' });
/** The mode a ranked ticket was issued for, read from its rules: the one source for its rating. */
export const rankedModeOf = (rules: Pick<MatchRequestRules, 'turbo'>): RankedMode => (rules.turbo ? 'turbo' : 'classic');
/** The request of a ranked pass (#1330): the seat's own version, profile and declared claim, as a join carries them. `mode` (#2926): absent = `classic`. */
export interface MatchRankedPassRequest { version: string; profileId?: string; declared: MatchDeclared; mode?: RankedMode }
/**
 * A pass the signal socket's `ranked` message redeems once; `expiresAt` in milliseconds. `mode` (#2926): the queue the pass opens. It is
 * absent from a server without Ranked Turbo, whose passes are all Classic: a client that asked for Turbo must not redeem such a pass.
 */
export interface MatchRankedPass { pass: string; expiresAt: number; mode?: RankedMode }
export interface MatchJoinRequest { version: string; profileId?: string; declared: MatchDeclared }
/**
 * A local log may end on a give-up (#2410): the unfinished log up to the pause, with `giveUp.seat` the side that gave up (0 in a
 * bot match, 0 or 1 in a tournament, null for two players on one device). The server settles it only for a seat the ticket's mode
 * allows; a log without the field and without a game over stays `no-finish`.
 */
export interface MatchGiveUp { seat: 0 | 1 | null }
export interface MatchSubmission { length: number; body: string; checksum: number; giveUp?: MatchGiveUp }

/**
 * Why a log earned nothing. `contradicts` (online, #1078 slice 3): the log disagrees with a state both seats confirmed, or
 * with its own seat's checkpoints; it is not stored and the ticket stays open. A version change is no rejection: the ticket is
 * void instead (`409 ticket-void`).
 */
export type MatchRejectReason = 'no-finish' | 'trailing-frames' | 'checksum' | 'disagree' | 'too-fast' | 'contradicts';
/**
 * Why a ticket was closed without penalty or result. `version`: a deploy changed the canonical version while the ticket was
 * open. The others close an online ticket that ended early (#1078 slice 3): `unattested` no state both seats confirmed,
 * `untouched` no point was played there, `undecided` the confirmed score is level (rows before the design of section 9),
 * `simultaneous` both sides ran out of their AFK time at once, `diverged` the seats committed different inputs, `interrupted`
 * no agreement and no seat silent by the cap, `unconfirmed` a finished log the live other seat did not confirm by the cap,
 * `released` a local ticket the client gave back before its match started (#2706: it never got the start mark).
 * One reason per ticket, the same for both seats: none of them names a seat (design note 9.4, rule 15).
 */
export type MatchVoidReason = 'version' | 'unattested' | 'untouched' | 'undecided' | 'simultaneous' | 'diverged' | 'interrupted' | 'unconfirmed' | 'released';
/**
 * Online checkpoints fall on multiples of this tick count: the state after 30, 60, … frames. One link of the digest chain covers
 * one stride (client `net/match-chain.ts`, server `matchChain`), and the client checks its peer's state checksum at the same ticks.
 */
export const MATCH_CHECKPOINT_STRIDE = 30;
/** How an online ticket ended when not both seats sent the same finished log. Absent: both logs agreed on a game over. */
export type MatchEnding = 'one-receipt' | 'afk' | 'departure' | 'giveup';
export interface VerifiedResult {
  ticketId: string;
  mode: MatchTicketMode;
  version: string;
  winner: 0 | 1;
  score: [number, number];
  sets: [number, number];
  setScores: [number, number][];
  smashes: [number, number];
  /**
   * Ball touches per side at the game over, for the touches quest (#1345). Absent on results of finished logs verified before
   * it and on AFK and departure endings, which credit no quest.
   */
  touches?: [number, number];
  /** A team match only (#3327): what each of the four places did of its side's touches and smashes. */
  places?: { touches: [number, number, number, number]; smashes: [number, number, number, number] };
  /**
   * What the achievements read of the end state (#2937): the longest rally, the largest deficit each side had and its four-touch
   * faults. Absent on results verified before it; an AFK or departure ending carries only the rally.
   */
  longest?: number;
  deficits?: [number, number];
  faults?: [number, number];
  ticks: number;
  playSeconds: number;
  checksum: number;
  /** Online only, when the match did not end with both seats' equal finished logs. */
  ending?: MatchEnding;
  /** AFK only: what decided the winner (won sets, points of the running set, or who ran out of time first). */
  basis?: 'sets' | 'points' | 'tiebreak';
  /**
   * Give-up only (#2410): the side that gave up, null for two players on one device. `winner` is then the other side, and for null a
   * placeholder (0) that nothing reads: nobody won.
   */
  giver?: 0 | 1 | null;
}
/**
 * A seat's progress report during an online match. `tick`: frames played, a multiple of `MATCH_CHECKPOINT_STRIDE` (the
 * client's zero-based checkpoint key + 1). `digest`: the first 128 bits of the SHA-256 chain over the input log up to `tick`,
 * as 32 lowercase hex characters (design note 2026-11-15, section 9.3); the confirmation. `checksum`: the u32 state
 * checksum, a desync hint only; the server ignores it.
 */
export interface MatchCheckpoint { tick: number; digest: string; checksum?: number }
/** What a seat reads of its ticket: open (pending), settled, rejected, or void with the reason. */
export type MatchTicketStatus =
  | { status: 'open' | 'settled' | 'rejected'; verdict: MatchVerdict }
  | { status: 'void'; reason: MatchVoidReason }
  /** An open ticket that never held evidence, past its 24 h: no result; every upload but a bot give-up (#2683) answers `ticket-expired`. */
  | { status: 'expired' };
/**
 * The reading seat's own rating step in a settled ranked ticket (#1424), on an accepted verdict of a ranked ticket only; never
 * the other seat's. `rated`: the rating before and after this ticket (`before` null: the account's first rated game), its rated
 * games after it and whether it is still provisional (`games < RATING_PROVISIONAL_GAMES`). `unrated`: the result stands but
 * changed no rating; it does not say why. Absent from unranked tickets and from servers before #1424.
 */
export type MatchSeatRating =
  | { kind: 'rated'; before: number | null; after: number; games: number; provisional: boolean }
  | { kind: 'unrated' };
export type MatchVerdict =
  | { status: 'accepted'; result: VerifiedResult; rating?: MatchSeatRating }
  | { status: 'pending' }
  | { status: 'rejected'; reason: MatchRejectReason };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const PROFILE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isMode = (v: unknown): v is MatchTicketMode => typeof v === 'string' && (MATCH_TICKET_MODES as readonly string[]).includes(v);
const isVersion = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;
const isProfileId = (v: unknown): v is string => typeof v === 'string' && PROFILE_ID.test(v);
/** An item id: letters (any script, colours are German), digits, `_`, `:`, `-`; no spaces or free text; at most 48 characters. */
const ITEM_ID = /^[\p{L}\p{N}][\p{L}\p{N}_:-]{0,47}$/u;
const DAY_KEY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isItemId = (v: unknown): v is string => typeof v === 'string' && ITEM_ID.test(v);
const hasOnly = (v: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(v).length === keys.length && keys.every(k => k in v);
const isLoadout = (v: unknown): v is MatchDeclaredLoadout =>
  isObj(v) && hasOnly(v, ['skin', 'parts', 'color', 'ball']) && isItemId(v.skin) && isItemId(v.color) && isItemId(v.ball)
  && Array.isArray(v.parts) && v.parts.length <= MATCH_DECLARED_MAX_PARTS && v.parts.every(isItemId);
const isQuestPeriod = (v: unknown): v is MatchDeclaredQuestPeriod =>
  isObj(v) && hasOnly(v, ['daily', 'weekly']) && typeof v.daily === 'string' && DAY_KEY.test(v.daily) && typeof v.weekly === 'string' && DAY_KEY.test(v.weekly);
/**
 * Server quests (#1345): a signed-in device says that a profile of its account is in play. The server counts the day by its own
 * clock in the profile's stored zone for the W01 visit quest; the body names only the profile.
 */
export interface QuestVisitRequest { profileId: string }
export const isQuestVisitRequest = (v: unknown): v is QuestVisitRequest => isObj(v) && hasOnly(v, ['profileId']) && isProfileId(v.profileId);
export const isMatchDeclared = (v: unknown): v is MatchDeclared => isObj(v) && hasOnly(v, ['loadout', 'questPeriod']) && isLoadout(v.loadout) && isQuestPeriod(v.questPeriod);
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);

const isCustom = (v: unknown): v is MatchCustomRules => isCustomShape(v, isNum);

const isRunShape = (v: unknown): v is MatchRunRules => isObj(v) && hasOnly(v, ['v', 'step', 'picks', ...('arena' in v ? ['arena'] : []), ...('card' in v ? ['card'] : [])]) && (v.v === 1 || v.v === 2) && isInt(v.step, 1, 999)
  && Array.isArray(v.picks) && v.picks.length < v.step && v.picks.length <= 64 && v.picks.every(p => typeof p === 'string' && p.length > 0 && p.length <= 16)
  && (!('arena' in v) || (typeof v.arena === 'string' && v.arena.length > 0 && v.arena.length <= 16)) && (!('card' in v) || v.card === 'gold' || v.card === 'xp');
const isMovesShape = (v: unknown): v is MatchMovesRules => v === 1 || (isObj(v) && hasOnly(v, ['v', ...MOVE_NUMBER_NAMES]) && v.v === 2 && MOVE_NUMBER_NAMES.every(k => isNum(v[k])));
const isTeamShape = (v: unknown): v is MatchTeamRules => isObj(v) && hasOnly(v, ['v', 'bots', 'own']) && isInt(v.v, 1, 999) && isInt(v.own, 0, 3)
  && Array.isArray(v.bots) && v.bots.length === 4 && v.bots.every(b => typeof b === 'boolean');
const isRequestRules = (v: unknown, mode: MatchTicketMode): v is MatchRequestRules =>
  isObj(v) && v.mode === mode && isCustom(v.custom) && typeof v.turbo === 'boolean' && (v.setsMode === 1 || v.setsMode === 3 || v.setsMode === 5)
  && (v.moves === undefined || isMovesShape(v.moves)) && (v.run === undefined || (mode === 'bot' && isRunShape(v.run)))
  && (v.team === undefined || ((mode === 'bot' || mode === '2p') && isTeamShape(v.team)));

const isPersonalityPair = (v: unknown): v is [MatchBotPersonality, MatchBotPersonality] =>
  Array.isArray(v) && v.length === 2 && v.every(p => typeof p === 'string' && p.length > 0 && p.length <= 32);

/** An event names only its schedule identity in a request; the server holds the rules and bounds (#1586). */
const EVENT_KEYS = ['kind', 'catalogVersion', 'weekId', 'eventId'] as const;
/** A career opponent id (#1725): lower-case letters, digits and `-`, at most 32 characters; the server checks it against its ladder. */
const isCareerId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{1,32}$/.test(v);
export const isMatchTicketRequest = (v: unknown): v is MatchTicketRequest =>
  isObj(v) && isVersion(v.version) && isMode(v.mode) && isRequestRules(v.rules, v.mode) && isMatchDeclared(v.declared)
  && (v.level === undefined || isInt(v.level, 0, 1000)) && (v.personality === undefined || isPersonalityPair(v.personality))
  && (v.initialFrame === undefined || isInt(v.initialFrame, 0, MATCH_MAX_INITIAL_FRAME))
  && (v.profileId === undefined || isProfileId(v.profileId)) && localSidesOk(v)
  && (v.mode === 'tournament' ? isBracketId(v.bracketId) : v.bracketId === undefined)
  && (v.event === undefined || (isEventPlaylist(v.event) && hasOnly(v.event as unknown as Record<string, unknown>, EVENT_KEYS) && (v.mode === 'bot' || v.mode === 'online')))
  // A career match is a plain bot match of a profile: never an event, never a bracket (#1725).
  && (v.career === undefined || (isCareerId(v.career) && v.mode === 'bot' && v.profileId !== undefined && v.event === undefined && v.bracketId === undefined))
  && (v.runSeed === undefined || (isInt(v.runSeed, 0, 2 ** 32 - 1) && (v.rules as MatchRequestRules).run !== undefined));

const isSideProfile = (v: unknown): v is string | null => v === null || isProfileId(v);
/** `profiles` and `declared1` of a ticket request: two-player and tournament only, never with `profileId`, two different profiles. */
function localSidesOk(v: Record<string, unknown>): boolean {
  if (v.profiles === undefined) return v.declared1 === undefined;
  const p = v.profiles;
  if (v.profileId !== undefined || (v.mode !== '2p' && v.mode !== 'tournament')) return false;
  if (!Array.isArray(p) || p.length !== 2 || !isSideProfile(p[0]) || !isSideProfile(p[1])) return false;
  if (p[0] === null && p[1] === null) return false;
  if (p[0] !== null && p[0] === p[1]) return false;
  return p[1] === null ? v.declared1 === undefined : isMatchDeclared(v.declared1);
}

export const isMatchJoinRequest = (v: unknown): v is MatchJoinRequest =>
  isObj(v) && isVersion(v.version) && (v.profileId === undefined || isProfileId(v.profileId)) && isMatchDeclared(v.declared);

/** `maxTicks`: the server's result route passes `Infinity` and answers a longer log `413 log-too-long` itself. */
export const isMatchSubmission = (v: unknown, maxTicks = MATCH_LOG_TICKS): v is MatchSubmission =>
  isObj(v) && isInt(v.length, 1, maxTicks) && typeof v.body === 'string' && isInt(v.checksum, 0, 2 ** 32 - 1)
  && (v.giveUp === undefined || (isObj(v.giveUp) && hasOnly(v.giveUp, ['seat']) && (v.giveUp.seat === null || v.giveUp.seat === 0 || v.giveUp.seat === 1)));

const isStoredRules = (v: unknown): v is MatchStoredRules => isObj(v) && isMode(v.mode) && isRequestRules(v, v.mode) && isInt(v.level, 0, 1000) && (v.personality === undefined || isPersonalityPair(v.personality));

const isSeed = (v: unknown): v is number => isInt(v, 0, 2 ** 31 - 1);
/** An online ticket carries its seed. A local one from this server does not (#2706); a client never plays a local one from the ticket. */
export const isMatchTicket = (v: unknown): v is MatchTicket =>
  isObj(v) && typeof v.id === 'string' && v.id.length > 0 && (v.side === 0 || v.side === 1) && isMode(v.mode) && (v.mode === 'online' ? isSeed(v.seed) : v.seed === undefined || isSeed(v.seed))
  && isStoredRules(v.rules) && isInt(v.initialFrame, 0, MATCH_MAX_INITIAL_FRAME) && isVersion(v.version) && isInt(v.expiresAt, 0, Number.MAX_SAFE_INTEGER) && isMatchDeclared(v.declared)
  && (v.weekendFactor === undefined || v.weekendFactor === 1 || v.weekendFactor === WEEKEND_BONUS_FACTOR)
  && (v.event === undefined || isEventPlaylist(v.event)) && (v.career === undefined || isCareerId(v.career));

/** The answer to the start mark of a local ticket (#2706): the match seed, the same for every repeat of the mark. */
export interface MatchStartReply { seed: number }
export const isMatchStartReply = (v: unknown): v is MatchStartReply => isObj(v) && hasOnly(v, ['seed']) && isSeed(v.seed);

export const isMatchRankedPassRequest = (v: unknown): v is MatchRankedPassRequest =>
  isObj(v) && isVersion(v.version) && (v.profileId === undefined || isProfileId(v.profileId)) && isMatchDeclared(v.declared) && (v.mode === undefined || isRankedMode(v.mode));

export const isMatchRankedPass = (v: unknown): v is MatchRankedPass =>
  isObj(v) && typeof v.pass === 'string' && v.pass.length >= 1 && v.pass.length <= 64 && isInt(v.expiresAt, 0, Number.MAX_SAFE_INTEGER) && (v.mode === undefined || isRankedMode(v.mode));

export const isMatchCheckpoint = (v: unknown): v is MatchCheckpoint =>
  isObj(v) && hasOnly(v, 'checksum' in v ? ['tick', 'digest', 'checksum'] : ['tick', 'digest']) && isInt(v.tick, MATCH_CHECKPOINT_STRIDE, MATCH_LOG_TICKS) && v.tick % MATCH_CHECKPOINT_STRIDE === 0
  && typeof v.digest === 'string' && /^[0-9a-f]{32}$/.test(v.digest) && (v.checksum === undefined || isInt(v.checksum, 0, 2 ** 32 - 1));

/**
 * Every reject and every void reason, each once. A `Record` over the union, so a reason added to either type without an entry
 * here fails the type check; the server's stored-reason split and both status guards read these, never their own list.
 */
const REJECT_REASONS: Record<MatchRejectReason, true> = { 'no-finish': true, 'trailing-frames': true, checksum: true, disagree: true, 'too-fast': true, contradicts: true };
const VOID_REASONS: Record<MatchVoidReason, true> = {
  version: true, unattested: true, untouched: true, undecided: true, simultaneous: true, diverged: true, interrupted: true, unconfirmed: true, released: true,
};
export const isMatchRejectReason = (v: unknown): v is MatchRejectReason => typeof v === 'string' && Object.prototype.hasOwnProperty.call(REJECT_REASONS, v);
export const isMatchVoidReason = (v: unknown): v is MatchVoidReason => typeof v === 'string' && Object.prototype.hasOwnProperty.call(VOID_REASONS, v);
const ENDINGS: readonly unknown[] = ['one-receipt', 'afk', 'departure', 'giveup'];
const BASES: readonly unknown[] = ['sets', 'points', 'tiebreak'];
const isResult = (v: unknown): v is VerifiedResult =>
  isObj(v) && typeof v.ticketId === 'string' && isMode(v.mode) && isVersion(v.version) && (v.winner === 0 || v.winner === 1)
  && isPair(v.score) && isPair(v.sets) && Array.isArray(v.setScores) && v.setScores.every(isPair) && isPair(v.smashes)
  && (v.touches === undefined || isPair(v.touches)) && (v.longest === undefined || isInt(v.longest, 0, MATCH_LOG_TICKS))
  && (v.deficits === undefined || isPair(v.deficits)) && (v.faults === undefined || isPair(v.faults)) && isInt(v.ticks, 0, MATCH_LOG_TICKS) && isNum(v.playSeconds) && isInt(v.checksum, 0, 2 ** 32 - 1)
  && (v.ending === undefined || ENDINGS.includes(v.ending)) && (v.basis === undefined || BASES.includes(v.basis))
  && (v.giver === undefined || v.giver === null || v.giver === 0 || v.giver === 1);

/**
 * The `rating` of an accepted verdict. `isMatchVerdict` does not check it, so a verdict with a malformed `rating` (or one from a
 * later server) still decodes; a reader takes `rating` only when this holds.
 */
export const isMatchSeatRating = (v: unknown): v is MatchSeatRating =>
  isObj(v) && (
    v.kind === 'unrated'
    || (v.kind === 'rated' && (v.before === null || isInt(v.before, -1e6, 1e6)) && isInt(v.after, -1e6, 1e6) && isInt(v.games, 1, Number.MAX_SAFE_INTEGER)
      && typeof v.provisional === 'boolean')
  );

export const isMatchVerdict = (v: unknown): v is MatchVerdict =>
  isObj(v) && (
    (v.status === 'accepted' && isResult(v.result))
    || v.status === 'pending'
    || (v.status === 'rejected' && isMatchRejectReason(v.reason))
  );

export const isMatchTicketStatus = (v: unknown): v is MatchTicketStatus =>
  isObj(v) && (
    ((v.status === 'open' || v.status === 'settled' || v.status === 'rejected') && isMatchVerdict(v.verdict))
    || (v.status === 'void' && isMatchVoidReason(v.reason))
    || (v.status === 'expired' && Object.keys(v).length === 1)
  );
