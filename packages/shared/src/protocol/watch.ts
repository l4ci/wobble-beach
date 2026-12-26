import { bool, exact, int, isObj, lit, loose, opt, pair, pattern, str, type Check } from './check';
import { playerName } from './player-name';

/** Live watching of an online match (#2895): what the two players send, the list of running matches, and what a spectator gets. */

/** How old a tick is when a spectator gets it. The server holds it back, so no client can see it earlier. */
export const WATCH_DELAY_MS = 5_000;
/** Ticks per message of the player who sends the inputs (one second at normal speed), and per checksum of the other player. */
export const WATCH_SEND_TICKS = 60, WATCH_CHECK_TICKS = 120;
/** Most ticks one message covers: how a player catches up when somebody starts to watch in the middle of a match. */
export const WATCH_PART_TICKS = 600;

export interface WatchLook { name: string; country: string; color: string; ball: string; skin: { id: string; parts: string[] } }
/** Everything a match is built from besides its inputs. `sim`: the simulation version that plays it. */
export interface WatchHead { seed: number; sim: number; rules: object; daytime: string; seasons: string[]; looks: [WatchLook, WatchLook] }

/** The confirmed inputs of both sides for the ticks `from` to `from + n`, in the replay body grammar, readable without the parts before. `sum`: the state checksum after the last of them. */
export interface WatchInputs { from: number; n: number; body: string; sum?: number }
/** Player to server, only after the server said `watch`. Head and score come once per match and per point; the rest only while somebody watches. */
export type WatchPlayerMsg =
  /** `signedIn`: the server lists the match only once this seat's account said so too (`watch-seat` on its presence socket). */
  | { t: 'watch-head'; signedIn: boolean; head: WatchHead }
  /** From the host, for the list. */
  | { t: 'watch-score'; score: [number, number] }
  /** From the host. */
  | ({ t: 'watch-inputs' } & WatchInputs)
  /** From the guest: SHA-256 over the frame records (`writeFrameRecord`) of the same ticks, as it has them. */
  | { t: 'watch-check'; from: number; n: number; digest: string; sum?: number };
/** Server to player. `on: false`: nobody watches. `key`: the secret of this seat for `watch-seat`; `from`: the first tick the server lacks. */
export type WatchAsk = { t: 'watch'; key: string; on: false } | { t: 'watch'; key: string; on: true; from: number };

export type WatchKind = 'quick' | 'ranked' | 'event';
/** One running match in the list. `full`: no place left. */
export interface WatchMatch { id: string; kind: WatchKind; score: [number, number]; viewers: number; full: boolean; looks: [WatchLook, WatchLook] }
/** `running`: how many matches of the asked simulation version anybody may watch; `matches`: at most `WATCH_LIST_MAX` of them. */
export interface WatchList { running: number; matches: WatchMatch[] }
export const WATCH_LIST_MAX = 40;

export type WatchClientMsg = { t: 'open'; id: string };
export type WatchServerMsg =
  /** `to`: how far the log goes that follows at once; the spectator joins there. */
  | { t: 'match'; kind: WatchKind; head: WatchHead; to: number; viewers: number }
  | ({ t: 'inputs' } & WatchInputs)
  | { t: 'viewers'; n: number }
  | { t: 'end'; reason: 'over' | 'unavailable' }
  | { t: 'error'; code: 'not-found' | 'full' | 'bad-request' };

const TICKS = int(0, 648_000), SUM = opt(int(0, 0xffffffff)), short = str(0, 64);
const N = int(1, WATCH_PART_TICKS);
const shortList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(short);
const rules: Check<object> = loose();

const kind: Check<WatchKind> = lit('quick', 'ranked', 'event');
const points = pair(int(0, 9999));

function cleanLook(l: unknown): WatchLook | null {
  if (!isObj(l) || !isObj(l.skin) || !short(l.country) || !short(l.color) || !short(l.ball) || !short(l.skin.id) || !shortList(l.skin.parts, 32)) return null;
  return { name: playerName(l.name) ?? '', country: l.country, color: l.color, ball: l.ball, skin: { id: l.skin.id, parts: l.skin.parts } };
}
function cleanLooks(v: unknown): [WatchLook, WatchLook] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const a = cleanLook(v[0]), b = cleanLook(v[1]);
  return a && b && [a, b];
}
/** Only the fields a spectator may see, names cleaned; null for a head no current build sends. */
function cleanHead(v: unknown): WatchHead | null {
  if (!isObj(v)) return null;
  const { seed, sim, daytime, seasons } = v, looks = cleanLooks(v.looks);
  if (!looks || !int(0)(seed) || !int(0)(sim) || !short(daytime) || !shortList(seasons, 16) || !rules(v.rules)) return null;
  return { seed, sim, rules: v.rules, daytime, seasons, looks };
}

const inputs = exact<Extract<WatchPlayerMsg, { t: 'watch-inputs' }>>({ t: lit('watch-inputs'), from: TICKS, n: N, body: str(1), sum: SUM });
const check = exact<Extract<WatchPlayerMsg, { t: 'watch-check' }>>({ t: lit('watch-check'), from: TICKS, n: N, digest: pattern(/^[0-9a-f]{64}$/), sum: SUM });

const score = exact<Extract<WatchPlayerMsg, { t: 'watch-score' }>>({ t: lit('watch-score'), score: points });

/** A decoded client message as one of a player's watch messages, or null. */
export function parseWatchPlayerMsg(v: Record<string, unknown>): WatchPlayerMsg | null {
  if (v.t === 'watch-head') { const head = cleanHead(v.head); return head && bool(v.signedIn) ? { t: 'watch-head', signedIn: v.signedIn, head } : null; }
  return inputs(v) || check(v) || score(v) ? v : null;
}

const open = exact<WatchClientMsg>({ t: lit('open'), id: str(1, 64) });
export function parseWatchClientMsg(raw: string): WatchClientMsg | null {
  try { const v: unknown = JSON.parse(raw); return open(v) ? v : null; } catch { return null; }
}

/** What a spectator hears, or null: names are cleaned again, and unknown fields do not pass. */
export function parseWatchServerMsg(raw: string): WatchServerMsg | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!isObj(v)) return null;
  if (v.t === 'match') { const head = cleanHead(v.head); return head && kind(v.kind) && TICKS(v.to) && int(0)(v.viewers) ? { t: 'match', kind: v.kind, head, to: v.to, viewers: v.viewers } : null; }
  if (v.t === 'inputs') { const { t, from, n, body, sum } = v; return TICKS(from) && N(n) && str(1)(body) && SUM(sum) ? { t, from, n, body, ...(sum === undefined ? {} : { sum }) } : null; }
  if (v.t === 'viewers') return int(0)(v.n) ? { t: 'viewers', n: v.n } : null;
  if (v.t === 'end') return { t: 'end', reason: v.reason === 'over' ? 'over' : 'unavailable' };
  return v.t === 'error' ? { t: 'error', code: v.code === 'full' ? 'full' : v.code === 'bad-request' ? 'bad-request' : 'not-found' } : null;
}

/** The reply of `GET /watch/matches`, or null. An entry this build cannot read is left out. */
export function parseWatchList(v: unknown): WatchList | null {
  if (!isObj(v) || !int(0)(v.running) || !Array.isArray(v.matches)) return null;
  const matches = v.matches.slice(0, WATCH_LIST_MAX).flatMap((m: unknown): WatchMatch[] => {
    const looks = isObj(m) ? cleanLooks(m.looks) : null;
    return looks && isObj(m) && short(m.id) && kind(m.kind) && points(m.score) && int(0)(m.viewers) && bool(m.full)
      ? [{ id: m.id, kind: m.kind, score: m.score, viewers: m.viewers, full: m.full, looks }] : [];
  });
  return { running: v.running, matches };
}
