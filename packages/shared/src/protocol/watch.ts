import { CUSTOM_KEYS, pickCustomRules, type CustomRules } from '../custom-rules';
import { bool, exact, int, isObj, lit, num, opt, pair, pattern, str, type Check } from './check';
import { playerName } from './player-name';

/** Live watching of an online match (#2895): what the two players send, the list of running matches, and what a spectator gets. */

/** How old a tick is at least when a spectator gets it. The server holds it back, so no client can see it earlier. */
export const WATCH_DELAY_MS = 5_000;
/** Ticks per message of the player who sends the inputs (one second at normal speed), and per checksum of the other player. */
export const WATCH_SEND_TICKS = 60, WATCH_CHECK_TICKS = 120;
/** Most ticks one message covers: how a player catches up when somebody starts to watch in the middle of a match. */
export const WATCH_PART_TICKS = 600;

export interface WatchLook { name: string; country: string; color: string; ball: string; skin: { id: string; parts: string[] } }
/** The rules of an online match as a replay stores them. */
export interface WatchRules { mode: 'online'; custom: CustomRules; turbo: boolean; setsMode: 1 | 3 | 5; level: number; ballR: number; maxTouches: number }
/** Everything a match is built from besides its inputs. `sim`: the simulation version that plays it. */
export interface WatchHead { seed: number; sim: number; rules: WatchRules; daytime: string; seasons: string[]; looks: [WatchLook, WatchLook] }

/** The confirmed inputs of both sides for the ticks `from` to `from + n`, in the replay body grammar, readable without the parts before. `sum`: the state checksum after the last of them. */
export interface WatchInputs { from: number; n: number; body: string; sum?: number }
/** Player to server, only after the server said `watch`. Head and end come once per match, the score once per point; inputs and checks only while somebody watches, from the side that was asked for them. */
export type WatchPlayerMsg =
  /** `signedIn`: the server lists the match only once this seat's account said so too (`watch-seat` on its presence socket). True as well while the client cannot tell. */
  | { t: 'watch-head'; signedIn: boolean; head: WatchHead }
  /** The same word again, when it changed during the match. */
  | { t: 'watch-account'; signedIn: boolean }
  /** From either side: the match ended after `ticks` ticks. The rest of its inputs may still follow. */
  | { t: 'watch-end'; ticks: number }
  /** From the host, for the list. */
  | { t: 'watch-score'; score: [number, number] }
  | ({ t: 'watch-inputs' } & WatchInputs)
  /** From the other side: SHA-256 over the frame records (`writeFrameRecord`) of the same ticks, as it has them. */
  | { t: 'watch-check'; from: number; n: number; digest: string; sum?: number };
/** Server to player: how many watch the match, and nothing about who. Only when the number changed, at once for the first spectator and else at most every 5 seconds; a `watch` with `on: false` counts as 0. */
export interface WatchCount { t: 'viewers'; n: number }
/** Server to player. `on: false`: nobody watches. `key`: the secret of this seat for `watch-seat`; `from`: the first tick the server lacks. `as`: what this side sends. The host starts with the inputs; the other side takes them over when the connection of their sender is away. */
export type WatchRole = 'inputs' | 'check';
export type WatchAsk = { t: 'watch'; key: string; on: false } | { t: 'watch'; key: string; on: true; as: WatchRole; from: number };

/** Who may watch a private match, as its host chose it: no rule of the match. Not said (an older client): nobody but the players, as with `none`. */
export type Spectators = 'friends' | 'none';
export const isSpectators: Check<Spectators> = lit('friends', 'none');

/** `private`: by a room code or a challenge. Only a friend of one of the players hears of such a match. */
export type WatchKind = 'quick' | 'ranked' | 'event' | 'private';
/** One running match in the list. `full`: no place left. `turbo` (#2926): a ranked match of the Turbo mode; absent otherwise. */
export interface WatchMatch { id: string; kind: WatchKind; turbo?: true; score: [number, number]; viewers: number; full: boolean; looks: [WatchLook, WatchLook] }
/** `running`: how many matches of the asked simulation version the asking person may watch; `matches`: at most `WATCH_LIST_MAX` of them. */
export interface WatchList { running: number; matches: WatchMatch[] }
export const WATCH_LIST_MAX = 40;

/** The scheme in `Authorization` with which a signed-in player names its pass (`watch-pass` on the presence socket) when it asks for the list. Without one, or with one that is not valid any more, the answer is that for a person without an account. */
export const WATCH_PASS_SCHEME = 'Watch ';
/** `pass`: as after `WATCH_PASS_SCHEME`; only a server that gave one hears it. */
export type WatchClientMsg = { t: 'open'; id: string; pass?: string };
export type WatchServerMsg =
  /** `to`: how far the log goes that follows at once; the spectator joins there. A second one on the same socket is the rematch. */
  | { t: 'match'; id: string; kind: WatchKind; head: WatchHead; to: number; viewers: number }
  | ({ t: 'inputs' } & WatchInputs)
  | { t: 'viewers'; n: number }
  /** `rematch`: the players are still together. The socket stays: either their next `match` follows or an `end` without it. */
  | { t: 'end'; reason: 'over' | 'unavailable'; rematch?: true }
  | { t: 'error'; code: 'not-found' | 'full' | 'bad-request' };

const TICKS = int(0, 648_000), SUM = opt(int(0, 0xffffffff)), short = str(0, 64);
const N = int(1, WATCH_PART_TICKS);
const shortList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(short);
/** Exactly the fields and values an online match can have: what passes is flat and small. */
const RULES = exact<WatchRules>({
  mode: lit('online'), turbo: bool, setsMode: lit(1, 3, 5), level: int(0, 1000), ballR: num(1, 500), maxTouches: int(1, 99),
  custom: (v): v is CustomRules => isObj(v) && Object.keys(v).length === CUSTOM_KEYS.length + 1 && pickCustomRules(v, false) !== null,
});

const kind: Check<WatchKind> = lit('quick', 'ranked', 'event', 'private');
const points = pair(int(0, 9999));

export function cleanWatchLook(l: unknown): WatchLook | null {
  if (!isObj(l) || !isObj(l.skin) || !short(l.country) || !short(l.color) || !short(l.ball) || !short(l.skin.id) || !shortList(l.skin.parts, 32)) return null;
  return { name: playerName(l.name) ?? '', country: l.country, color: l.color, ball: l.ball, skin: { id: l.skin.id, parts: l.skin.parts } };
}
function cleanLooks(v: unknown): [WatchLook, WatchLook] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const a = cleanWatchLook(v[0]), b = cleanWatchLook(v[1]);
  return a && b && [a, b];
}
/** Only the fields a spectator may see, names cleaned; null for a head no current build sends. */
function cleanHead(v: unknown): WatchHead | null {
  if (!isObj(v)) return null;
  const { seed, sim, daytime, seasons } = v, looks = cleanLooks(v.looks);
  if (!looks || !int(0, 0xffffffff)(seed) || !int(0, 999_999)(sim) || !short(daytime) || !shortList(seasons, 16) || !RULES(v.rules)) return null;
  return { seed, sim, rules: v.rules, daytime, seasons, looks };
}

const inputs = exact<Extract<WatchPlayerMsg, { t: 'watch-inputs' }>>({ t: lit('watch-inputs'), from: TICKS, n: N, body: str(1), sum: SUM });
const check = exact<Extract<WatchPlayerMsg, { t: 'watch-check' }>>({ t: lit('watch-check'), from: TICKS, n: N, digest: pattern(/^[0-9a-f]{64}$/), sum: SUM });

const score = exact<Extract<WatchPlayerMsg, { t: 'watch-score' }>>({ t: lit('watch-score'), score: points });
const account = exact<Extract<WatchPlayerMsg, { t: 'watch-account' }>>({ t: lit('watch-account'), signedIn: bool });
const end = exact<Extract<WatchPlayerMsg, { t: 'watch-end' }>>({ t: lit('watch-end'), ticks: TICKS });

/** A decoded client message as one of a player's watch messages, or null. */
export function parseWatchPlayerMsg(v: Record<string, unknown>): WatchPlayerMsg | null {
  if (v.t === 'watch-head') { const head = cleanHead(v.head); return head && bool(v.signedIn) ? { t: 'watch-head', signedIn: v.signedIn, head } : null; }
  return inputs(v) || check(v) || score(v) || account(v) || end(v) ? v : null;
}

const open = exact<WatchClientMsg>({ t: lit('open'), id: str(1, 64), pass: opt(str(1, 64)) });
export function parseWatchClientMsg(raw: string): WatchClientMsg | null {
  try { const v: unknown = JSON.parse(raw); return open(v) ? v : null; } catch { return null; }
}

/** What a spectator hears, or null: names are cleaned again, and unknown fields do not pass. */
export function parseWatchServerMsg(raw: string): WatchServerMsg | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!isObj(v)) return null;
  if (v.t === 'match') { const head = cleanHead(v.head); return head && str(1, 64)(v.id) && kind(v.kind) && TICKS(v.to) && int(0)(v.viewers) ? { t: 'match', id: v.id, kind: v.kind, head, to: v.to, viewers: v.viewers } : null; }
  if (v.t === 'inputs') { const { t, from, n, body, sum } = v; return TICKS(from) && N(n) && str(1)(body) && SUM(sum) ? { t, from, n, body, ...(sum === undefined ? {} : { sum }) } : null; }
  if (v.t === 'viewers') return int(0)(v.n) ? { t: 'viewers', n: v.n } : null;
  if (v.t === 'end') return v.reason === 'over' ? { t: 'end', reason: 'over', ...(v.rematch === true && { rematch: true }) } : { t: 'end', reason: 'unavailable' };
  return v.t === 'error' ? { t: 'error', code: v.code === 'full' ? 'full' : v.code === 'bad-request' ? 'bad-request' : 'not-found' } : null;
}

/** The reply of `GET /watch/matches`, or null. An entry this build cannot read is left out. */
export function parseWatchList(v: unknown): WatchList | null {
  if (!isObj(v) || !int(0)(v.running) || !Array.isArray(v.matches)) return null;
  const matches = v.matches.slice(0, WATCH_LIST_MAX).flatMap((m: unknown): WatchMatch[] => {
    const looks = isObj(m) ? cleanLooks(m.looks) : null;
    return looks && isObj(m) && short(m.id) && kind(m.kind) && points(m.score) && int(0)(m.viewers) && bool(m.full)
      ? [{ id: m.id, kind: m.kind, ...(m.turbo === true ? { turbo: true } : {}), score: m.score, viewers: m.viewers, full: m.full, looks }] : [];
  });
  return { running: v.running, matches };
}
