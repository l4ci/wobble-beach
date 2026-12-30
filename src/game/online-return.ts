import type { MatchTicket, RankedMode } from '@wobble/shared/protocol';
import { isEventPlaylist, isMatchTicket } from '@wobble/shared/protocol';
import { RECONNECT_MS, SCORELESS_ABANDON_MS } from '../config/net';
import type { HandshakeResult } from '../net/handshake';
import { parseCosmetics, parseRules } from '../net/hello-fields';
import type { KeyValueStore } from '../storage/kv-repository';
import { KEYS } from '../storage/keys';
import type { PauseMemory } from './online-resume';

/**
 * The running online match of this device (#2964), for a page that was closed or crashed. The inputs are not here: the player who
 * stayed sends them. `room` holds what takes the seat back; it goes as soon as the match or the time to return is over, and what is
 * left says how the match ended.
 */
export interface OnlineReturnRoom {
  code: string;
  /** The server's token of this seat. */
  seat: string;
  /** The fingerprint of the other player's page. */
  peer: string;
  quick: boolean;
  privateRoom: boolean;
  ranked: boolean;
  rankedMode: RankedMode | null;
  /** A match of a tournament between devices, and whether it pays. */
  bracket: 'paid' | 'unpaid' | null;
  /** The match began as an accepted challenge: its rematch keeps those rules. */
  challenge: boolean;
  result: HandshakeResult;
  weekendFactor: number;
  ticket: MatchTicket | null;
  /** The win streak before the match took it away; null while it did not. */
  streak: number | null;
  /** How long the other side waits for a page that is gone now. */
  waitMs: number;
  away: [number, number];
  pause: PauseMemory;
  /** The ticks this page had played. */
  ticks: number;
  /** The confirmed inputs up to `tick` as one digest: the inputs that come back must be these. */
  check: { tick: number; digest: string } | null;
}
/** The place in a tournament between devices (#2892) that a match belongs to: the room and seat there, the match of the bracket and its run. */
export interface CupPlace { room: string; seat: string; run: number; match: number }
/** How a match ended for this player; `unknown`: nobody can say it here. */
export type ReturnEnd = 'lost' | 'won' | 'void' | 'unknown';
export interface OnlineReturnRecord {
  build: string;
  sim: number;
  /** Wall clock (ms) of the last sign of life of the page that played. */
  at: number;
  profileId: string | null;
  account: string | null;
  side: 0 | 1;
  opponent: string;
  /** Host first. */
  score: [number, number];
  sets: [number, number];
  /** Leaving now counts as a loss. */
  counts: boolean;
  room: OnlineReturnRoom | null;
  cup: CupPlace | null;
  /** The match ticket's id: its server knows the result. */
  ticket: string | null;
  /** Once there is no way back; `told`: a server said it, so it is final. */
  end: ReturnEnd;
  told: boolean;
}

/** How long the notice of an ended match waits for the player. */
export const RETURN_NEWS_MS = 24 * 3_600_000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === 'string' && v !== '';
const orNull = <T>(is: (v: unknown) => v is T) => (v: unknown): v is T | null => v === null || is(v);
const pair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(amount);
const flag = (v: unknown): v is boolean => typeof v === 'boolean';

function pauseOf(v: unknown): PauseMemory | null {
  return isObj(v) && natural(v.rev) && natural(v.serial) && natural(v.seq) && pair(v.used) && flag(v.point)
    ? { rev: v.rev, serial: v.serial, seq: v.seq, used: [v.used[0], v.used[1]], point: v.point } : null;
}
/** The agreed start of the match. An event that does not read makes the record unusable: it must never become an ordinary match. */
function resultOf(v: unknown): HandshakeResult | null {
  if (!isObj(v) || !Array.isArray(v.cosmetics) || v.cosmetics.length !== 2 || (v.playlist !== undefined && !isEventPlaylist(v.playlist))) return null;
  const rules = parseRules(v.rules), host = parseCosmetics(v.cosmetics[0]), guest = parseCosmetics(v.cosmetics[1]);
  if (!rules || !host || !guest || typeof v.seed !== 'number' || !Number.isInteger(v.seed) || !text(v.daytime) || !Array.isArray(v.seasons)
    || !v.seasons.every(text) || !natural(v.delay) || !natural(v.maxPredictionTicks)) return null;
  return { rules, seed: v.seed, daytime: v.daytime as HandshakeResult['daytime'], seasons: v.seasons as HandshakeResult['seasons'], delay: v.delay, maxPredictionTicks: v.maxPredictionTicks, cosmetics: [host, guest], ...(v.playlist ? { playlist: v.playlist } : {}) };
}
function cupOf(v: unknown): CupPlace | null {
  return isObj(v) && text(v.room) && text(v.seat) && natural(v.run) && natural(v.match) ? { room: v.room, seat: v.seat, run: v.run, match: v.match } : null;
}
/** A tournament match whose mark or place does not read is refused like an event: ordinary rules do not hold for it. Older records have no mark. */
function roomOf(v: unknown, cup: CupPlace | null): OnlineReturnRoom | null {
  if (!isObj(v)) return null;
  const bracket = v.bracket ?? null;
  if (bracket !== null && ((bracket !== 'paid' && bracket !== 'unpaid') || !cup)) return null;
  const result = resultOf(v.result), pause = pauseOf(v.pause), c = v.check;
  if (!result || !pause || !text(v.code) || !text(v.seat) || !text(v.peer) || !flag(v.quick) || !flag(v.privateRoom) || !flag(v.ranked) || !flag(v.challenge)
    || !(v.rankedMode === null || v.rankedMode === 'classic' || v.rankedMode === 'turbo') || !amount(v.weekendFactor) || !orNull(isMatchTicket)(v.ticket)
    || !orNull(natural)(v.streak) || !amount(v.waitMs) || !pair(v.away) || !natural(v.ticks) || !(c === null || (isObj(c) && natural(c.tick) && text(c.digest)))) return null;
  return {
    code: v.code, seat: v.seat, peer: v.peer, quick: v.quick, privateRoom: v.privateRoom, ranked: v.ranked, rankedMode: v.rankedMode, bracket, challenge: v.challenge, result,
    weekendFactor: v.weekendFactor, ticket: v.ticket, streak: v.streak, waitMs: Math.min(v.waitMs, RECONNECT_MS), away: [v.away[0], v.away[1]], ticks: v.ticks, pause,
    check: c === null ? null : { tick: c.tick as number, digest: c.digest as string },
  };
}

/** The stored record, or null when there is none or it does not read. Never throws. */
export function readOnlineReturn(kv: KeyValueStore): OnlineReturnRecord | null {
  try {
    const v: unknown = JSON.parse(kv.get(KEYS.onlineReturn) ?? 'null');
    if (!isObj(v) || !text(v.build) || !natural(v.sim) || !amount(v.at) || !orNull(text)(v.profileId) || !orNull(text)(v.account) || (v.side !== 0 && v.side !== 1)
      || typeof v.opponent !== 'string' || !pair(v.score) || !pair(v.sets) || !flag(v.counts)) return null;
    const cup = cupOf(v.cup);
    return { build: v.build, sim: v.sim, at: v.at, profileId: v.profileId, account: v.account, side: v.side, opponent: v.opponent, score: [v.score[0], v.score[1]], sets: [v.sets[0], v.sets[1]], counts: v.counts, room: roomOf(v.room, cup),
      cup, ticket: text(v.ticket) ? v.ticket : null, end: v.end === 'lost' || v.end === 'won' || v.end === 'void' ? v.end : 'unknown', told: v.told === true };
  } catch { return null; }
}
/** False when the store refused the write. */
export function writeOnlineReturn(kv: KeyValueStore, r: OnlineReturnRecord): boolean {
  try { kv.set(KEYS.onlineReturn, JSON.stringify(r)); return true; } catch { return false; }
}
export function dropOnlineReturn(kv: KeyValueStore): void { try { kv.remove(KEYS.onlineReturn); } catch { /* a blocked store holds nothing */ } }

/** A page that is not back in the match by then gives its seat up this long before the other side stops waiting: that side must see an empty seat. */
const RETURN_MARGIN_MS = 2_000;
/** How long the page that comes back at `now` (wall clock) still has; 0 when the time is over. A clock that went back gives no extra time. */
export function returnLeft(r: Pick<OnlineReturnRecord, 'at' | 'side'>, room: Pick<OnlineReturnRoom, 'waitMs' | 'away'>, now: number): number {
  const span = Math.max(0, room.waitMs - room.away[r.side] - RETURN_MARGIN_MS);
  return Math.max(0, Math.min(span, r.at + span - now));
}
/** How long the other side waits for one that goes now (`linkLost`). */
export const returnWaitMs = (scorelessPause: boolean, scorelessCounts: boolean): number => (scorelessPause && !scorelessCounts ? SCORELESS_ABANDON_MS : RECONNECT_MS);
