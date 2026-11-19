/**
 * Match tickets and verified results (#1078, slice 2). The server issues a ticket (seed, rules, version) before a match;
 * the client later submits only its input log and the claimed final checksum. Everything else the verifier uses comes from
 * the stored ticket. Dark until the server env `MATCH_VERIFY=1` is set.
 */
/** `bots` (bot against bot) is not a ticket mode: it settles nothing. */
export const MATCH_TICKET_MODES = ['bot', '2p', 'tournament', 'online'] as const;
export type MatchTicketMode = typeof MATCH_TICKET_MODES[number];

/** An offline-started match may upload within 24 hours of its ticket. */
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

/** Custom-mode fields as the client's `CustomRules`; the server checks every value against the allowed choices. */
export interface MatchCustomRules { on: boolean; speed: number; sets: number; points: number; deuce: boolean; gravity: number; ball: number; touches: number }
/** Rules a ticket request names (no `level`, no ball or touch overrides). */
export interface MatchRequestRules { mode: MatchTicketMode; custom: MatchCustomRules; turbo: boolean; setsMode: 1 | 3 | 5 }
/** Rules as the server stores and the verifier replays them. */
export interface MatchStoredRules extends MatchRequestRules { level: number }

export interface MatchTicketRequest {
  version: string;
  mode: MatchTicketMode;
  rules: MatchRequestRules;
  level?: number;
  initialFrame?: number;
  /** Must name a live profile of the account's synced collection, else `400 unknown-profile`. */
  profileId?: string;
}
export interface MatchTicket {
  id: string;
  side: 0 | 1;
  mode: MatchTicketMode;
  seed: number;
  rules: MatchStoredRules;
  initialFrame: number;
  version: string;
  /** Milliseconds. */
  expiresAt: number;
}
export interface MatchJoinRequest { version: string; profileId?: string }
export interface MatchSubmission { length: number; body: string; checksum: number }

/** Why a log earned nothing. A version change is no rejection: the ticket is void instead (`409 ticket-void`). */
export type MatchRejectReason = 'no-finish' | 'trailing-frames' | 'checksum' | 'disagree';
/** Why a ticket was closed without penalty. `version`: a deploy changed the canonical version while the ticket was open. */
export type MatchVoidReason = 'version';
export interface VerifiedResult {
  ticketId: string;
  mode: MatchTicketMode;
  version: string;
  winner: 0 | 1;
  score: [number, number];
  sets: [number, number];
  setScores: [number, number][];
  smashes: [number, number];
  ticks: number;
  playSeconds: number;
  checksum: number;
}
export type MatchVerdict =
  | { status: 'accepted'; result: VerifiedResult }
  | { status: 'pending' }
  | { status: 'rejected'; reason: MatchRejectReason };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const PROFILE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isMode = (v: unknown): v is MatchTicketMode => typeof v === 'string' && (MATCH_TICKET_MODES as readonly string[]).includes(v);
const isVersion = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;
const isProfileId = (v: unknown): v is string => typeof v === 'string' && PROFILE_ID.test(v);
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);

const isCustom = (v: unknown): v is MatchCustomRules =>
  isObj(v) && typeof v.on === 'boolean' && typeof v.deuce === 'boolean' && isNum(v.speed) && isNum(v.sets) && isNum(v.points) && isNum(v.gravity) && isNum(v.ball) && isNum(v.touches);

const isRequestRules = (v: unknown, mode: MatchTicketMode): v is MatchRequestRules =>
  isObj(v) && v.mode === mode && isCustom(v.custom) && typeof v.turbo === 'boolean' && (v.setsMode === 1 || v.setsMode === 3 || v.setsMode === 5);

export const isMatchTicketRequest = (v: unknown): v is MatchTicketRequest =>
  isObj(v) && isVersion(v.version) && isMode(v.mode) && isRequestRules(v.rules, v.mode)
  && (v.level === undefined || isInt(v.level, 0, 1000))
  && (v.initialFrame === undefined || isInt(v.initialFrame, 0, MATCH_MAX_INITIAL_FRAME))
  && (v.profileId === undefined || isProfileId(v.profileId));

export const isMatchJoinRequest = (v: unknown): v is MatchJoinRequest =>
  isObj(v) && isVersion(v.version) && (v.profileId === undefined || isProfileId(v.profileId));

export const isMatchSubmission = (v: unknown): v is MatchSubmission =>
  isObj(v) && isInt(v.length, 1, MATCH_LOG_TICKS) && typeof v.body === 'string' && isInt(v.checksum, 0, 2 ** 32 - 1);

const isStoredRules = (v: unknown): v is MatchStoredRules => isObj(v) && isMode(v.mode) && isRequestRules(v, v.mode) && isInt(v.level, 0, 1000);

export const isMatchTicket = (v: unknown): v is MatchTicket =>
  isObj(v) && typeof v.id === 'string' && v.id.length > 0 && (v.side === 0 || v.side === 1) && isMode(v.mode) && isInt(v.seed, 0, 2 ** 31 - 1)
  && isStoredRules(v.rules) && isInt(v.initialFrame, 0, MATCH_MAX_INITIAL_FRAME) && isVersion(v.version) && isInt(v.expiresAt, 0, Number.MAX_SAFE_INTEGER);

const REJECT_REASONS: readonly string[] = ['no-finish', 'trailing-frames', 'checksum', 'disagree'];
const isResult = (v: unknown): v is VerifiedResult =>
  isObj(v) && typeof v.ticketId === 'string' && isMode(v.mode) && isVersion(v.version) && (v.winner === 0 || v.winner === 1)
  && isPair(v.score) && isPair(v.sets) && Array.isArray(v.setScores) && v.setScores.every(isPair) && isPair(v.smashes)
  && isInt(v.ticks, 0, MATCH_LOG_TICKS) && isNum(v.playSeconds) && isInt(v.checksum, 0, 2 ** 32 - 1);

export const isMatchVerdict = (v: unknown): v is MatchVerdict =>
  isObj(v) && (
    (v.status === 'accepted' && isResult(v.result))
    || v.status === 'pending'
    || (v.status === 'rejected' && typeof v.reason === 'string' && REJECT_REASONS.includes(v.reason))
  );
