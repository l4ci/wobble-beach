import { exact, int, isObj, lit, loose, opt, pattern, str, type Check } from './check';
import { playerName } from './player-name';

/** Live watching of an online match (#2895): what the two players send while somebody watches, and what a spectator gets. */

/** How old a tick is when a spectator gets it. The server holds it back, so no client can see it earlier. */
export const WATCH_DELAY_MS = 5_000;
/** Ticks per message of the player who sends the inputs (one second at normal speed), and per checksum of the other player. */
export const WATCH_SEND_TICKS = 60, WATCH_CHECK_TICKS = 120;
/** Most ticks one message covers: how a player catches up when somebody starts to watch in the middle of a match. */
export const WATCH_PART_TICKS = 600;

export interface WatchLook { name: string; color: string; ball: string; skin: { id: string; parts: string[] } }
/** Everything a match is built from besides its inputs. `sim`: the simulation version that plays it. */
export interface WatchHead { seed: number; sim: number; rules: object; daytime: string; seasons: string[]; looks: [WatchLook, WatchLook] }

/** The confirmed inputs of both sides for the ticks `from` to `from + n`, in the replay body grammar, readable without the parts before. `sum`: the state checksum after the last of them. */
export interface WatchInputs { from: number; n: number; body: string; sum?: number }
/** Player to server, only after the server asked with `watch`. */
export type WatchPlayerMsg =
  | { t: 'watch-head'; head: WatchHead }
  /** From the host. */
  | ({ t: 'watch-inputs' } & WatchInputs)
  /** From the guest: SHA-256 over the frame records (`writeFrameRecord`) of the same ticks, as it has them. */
  | { t: 'watch-check'; from: number; n: number; digest: string; sum?: number };
/** Server to player. The first one of a match only says that this server can show it; `from`: the first tick the server lacks. */
export type WatchAsk = { t: 'watch'; on: false } | { t: 'watch'; on: true; from: number };

export type WatchClientMsg = { t: 'open'; id: string };
export type WatchServerMsg =
  | { t: 'match'; head: WatchHead }
  | ({ t: 'inputs' } & WatchInputs)
  | { t: 'end'; reason: 'over' | 'unavailable' }
  | { t: 'error'; code: 'not-found' | 'full' | 'bad-request' };

const TICKS = int(0, 648_000), SUM = opt(int(0, 0xffffffff)), short = str(0, 64);
const N = int(1, WATCH_PART_TICKS);
const shortList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(short);
const rules: Check<object> = loose();

/** Only the fields a spectator may see, names cleaned; null for a head no current build sends. */
function cleanHead(v: unknown): WatchHead | null {
  if (!isObj(v) || !Array.isArray(v.looks) || v.looks.length !== 2) return null;
  const { seed, sim, daytime, seasons } = v;
  if (!int(0)(seed) || !int(0)(sim) || !short(daytime) || !shortList(seasons, 16) || !rules(v.rules)) return null;
  const looks = v.looks.map((l): WatchLook | null => isObj(l) && isObj(l.skin) && short(l.color) && short(l.ball) && short(l.skin.id) && shortList(l.skin.parts, 32)
    ? { name: playerName(l.name) ?? '', color: l.color, ball: l.ball, skin: { id: l.skin.id, parts: l.skin.parts } } : null);
  return looks[0] && looks[1] ? { seed, sim, rules: v.rules, daytime, seasons, looks: [looks[0], looks[1]] } : null;
}

const inputs = exact<Extract<WatchPlayerMsg, { t: 'watch-inputs' }>>({ t: lit('watch-inputs'), from: TICKS, n: N, body: str(1), sum: SUM });
const check = exact<Extract<WatchPlayerMsg, { t: 'watch-check' }>>({ t: lit('watch-check'), from: TICKS, n: N, digest: pattern(/^[0-9a-f]{64}$/), sum: SUM });

/** A decoded client message as one of a player's watch messages, or null. */
export function parseWatchPlayerMsg(v: Record<string, unknown>): WatchPlayerMsg | null {
  if (v.t === 'watch-head') { const head = cleanHead(v.head); return head && { t: 'watch-head', head }; }
  return inputs(v) || check(v) ? v : null;
}

const open = exact<WatchClientMsg>({ t: lit('open'), id: str(1, 64) });
export function parseWatchClientMsg(raw: string): WatchClientMsg | null {
  try { const v: unknown = JSON.parse(raw); return open(v) ? v : null; } catch { return null; }
}
