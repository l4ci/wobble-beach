/** The moves of the running playtest (#2982). A new playtest changes this list, the columns of `playtest_votes` and the client's texts. */
import { hasControlChar } from './free-text';
/** The running playtest for its reminder (#3211): a new one gets a new `id` and the UTC day it starts. */
export const PLAYTEST_ROUND: Readonly<{ id: string; since: string }> = { id: 'moves', since: '2026-12-27' };
export const PLAYTEST_VOTE_MOVES = ['crouch', 'spike', 'dive'] as const;
/** How the player steered in the match before the vote. `keyboard` includes the mouse, `touch` includes tilt. */
export const PLAYTEST_DEVICES = ['keyboard', 'touch', 'gamepad'] as const;
export const PLAYTEST_MATCHES = ['bot', 'online'] as const;
export const PLAYTEST_COMMENT_MAX = 300;
/** Four bytes per character, and the rest of the message. */
export const PLAYTEST_BODY_BYTES = 2048;

export type PlaytestVoteMove = typeof PLAYTEST_VOTE_MOVES[number];
export type PlaytestDevice = typeof PLAYTEST_DEVICES[number];
export type PlaytestMatch = typeof PLAYTEST_MATCHES[number];
export type PlaytestThumbs = Partial<Record<PlaytestVoteMove, 'up' | 'down'>>;

/** One device's whole opinion: it replaces what the device sent before. No thumb and no comment deletes it. */
export interface PlaytestVoteMessage {
  /** A random UUID the game made for the votes alone; it is no device key and no account id. */
  id: string;
  device: PlaytestDevice;
  mode: PlaytestMatch;
  votes: PlaytestThumbs;
  comment: string;
  /** The set of numbers the player rates (#3065), as `GET /playtest` names it. Absent: version 1 of the moves, from before the sets. */
  set?: number;
}
/** The number of a set, as the server counts them. */
export const isPlaytestSetNo = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2 ** 31;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isPlaytestVotes = (v: unknown): v is PlaytestThumbs =>
  plain(v) && Object.entries(v).every(([move, thumb]) => (PLAYTEST_VOTE_MOVES as readonly string[]).includes(move) && (thumb === 'up' || thumb === 'down'));
const KEYS = ['id', 'device', 'mode', 'votes', 'comment'];
const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The exact shape and nothing else, so no other data can come along. A comment may hold line breaks and no other control character. */
export function isPlaytestVoteMessage(v: unknown): v is PlaytestVoteMessage {
  return plain(v) && Object.keys(v).length === KEYS.length + (Object.hasOwn(v, 'set') ? 1 : 0) && KEYS.every(k => Object.hasOwn(v, k))
    && (!Object.hasOwn(v, 'set') || isPlaytestSetNo(v.set))
    && typeof v.id === 'string' && UUID.test(v.id)
    && (PLAYTEST_DEVICES as readonly unknown[]).includes(v.device) && (PLAYTEST_MATCHES as readonly unknown[]).includes(v.mode)
    && isPlaytestVotes(v.votes)
    && typeof v.comment === 'string' && v.comment.length <= PLAYTEST_COMMENT_MAX && !hasControlChar(v.comment);
}

/** A set of numbers of the moves (#3065). Only the shape is checked here; the ranges are the simulation's (`isMovesRules`). */
export interface PlaytestSet { no: number; numbers: Readonly<Record<string, number>> }
export const isPlaytestNumbers = (v: unknown): v is PlaytestSet['numbers'] => plain(v) && Object.values(v).every(n => typeof n === 'number' && Number.isFinite(n));
export const isPlaytestSet = (v: unknown): v is PlaytestSet => plain(v) && isPlaytestSetNo(v.no) && isPlaytestNumbers(v.numbers);

/** Answer of `GET /playtest`: whether the server takes votes now, whether it pairs playtest players online, and the numbers new matches use. `set` null: the server has sets but cannot name the active one now (not readable, or `PLAYTEST=off`), so the game keeps the last one it knows. No `set`: a server from before the sets (#3065), where the standard numbers apply. */
export interface PlaytestState { votes: boolean; online?: true; set?: PlaytestSet | null }
export const isPlaytestState = (v: unknown): v is PlaytestState => plain(v) && typeof v.votes === 'boolean' && (v.online === undefined || v.online === true) && (v.set === undefined || v.set === null || isPlaytestSet(v.set));
