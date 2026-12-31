import { CUSTOM_KEYS } from '../custom-rules';
import { decodeChallengeRules } from '../challenge-rules';
import { bool, exact, int, isObj, lit, list, nullable, opt, pair, pattern, str, tagged, type Check } from './check';
import { ROOM_CODE_ALPHABET } from './room-code';
import { cleanWatchLook, type WatchLook } from './watch';

/**
 * Tournaments between devices (#2892): one `/tournament` socket per player for the whole tournament. The room and its bracket live in
 * the server's memory; every pair plays an ordinary online match in a match room that the server reserves for them.
 */

export const TOUR_PLACES = [4, 8, 16] as const;
export type TourPlaces = (typeof TOUR_PLACES)[number];
/** Fewest players a tournament starts with. */
export const TOUR_MIN_PLAYERS = 3;
/** A pair has this long to press Ready, and a player who is not ready then this much longer before the match is lost. */
export const TOUR_READY_MS = 30_000, TOUR_NO_SHOW_MS = 60_000;
/** How long a player whose connection broke may take to come back before the opponent advances. */
export const TOUR_RETURN_MS = 60_000;
/** A tournament waits this long, from the message, for a player who is away and was sent one (#3210). */
export const TOUR_PUSH_WAIT_MS = 180_000;
export const TOUR_CODE_LENGTH = 6;
/** Longest piece of an input log in one message, and the most pieces of one log. */
export const TOUR_LOG_PART = 16_384, TOUR_LOG_PARTS = 64;
export const TOUR_MAX_BYTES = TOUR_LOG_PART + 1024;

/**
 * `rules`: the code of `encodeChallengeRules`. `open`: anybody finds the room in the list; absent or false: a private room. An older server closes
 * the socket on this field, so a client sends it only when it is true and the server has answered `GET /tournament/rooms`.
 */
export interface TourSettings { places: TourPlaces; rules: string; open?: boolean }

/** Whether a room may play by these settings: best of three only with fewer than 16 places, longer matches never. Custom rules bring their own number of sets. */
export function tourSettingsOk({ places, rules }: { places: number; rules: string }): boolean {
  const chosen = decodeChallengeRules(rules), sets = chosen?.custom.on ? chosen.custom.sets : chosen?.setsMode;
  return (TOUR_PLACES as readonly number[]).includes(places) && (sets === 1 || (sets === 3 && places < 16));
}

/** `sum`: checksum of the final state. */
export interface TourReport { run: number; /** `over`: the last point was played; `left`: the opponent left or gave up, or this player did; `none`: no result. */ end: 'over' | 'left' | 'none'; winner: 0 | 1 | null; score: [number, number]; sets: [number, number]; sum: number }

/** The first message is `create` or `join`. Host only: `settings`, `kick`, `ban`, `start`. */
export type TourClientMsg =
  | ({ t: 'create'; pass: string; look: WatchLook } & TourSettings)
  /** `room`: the token of the link or the typed code. `seat`: the secret of a place this page already holds. */
  | { t: 'join'; pass: string; look: WatchLook; room: string; seat?: string }
  | ({ t: 'settings' } & TourSettings)
  | { t: 'kick'; id: number }
  | { t: 'ban'; id: number }
  | { t: 'start' }
  /** Before the start: gives the place back. After it: gives the tournament up. */
  | { t: 'leave' }
  | { t: 'ready'; match: number }
  /** From the first player of a pair, once per point. `run` names the match room, so a late word never counts for a repeat. */
  | { t: 'score'; run: number; score: [number, number]; sets: [number, number] }
  | ({ t: 'result' } & TourReport)
  /** The seed of the match this page plays: once at its start, and as the answer to `ask`. Null: this page does not have the match. */
  | { t: 'here'; run: number; seed: number | null }
  /** The input log the server asked for, in `of` pieces. */
  | { t: 'log'; run: number; seed: number; length: number; sum: number; part: number; of: number; body: string };

export interface TourPlayerView { id: number; guest: boolean; /** The connection stands. */ on: boolean; look: WatchLook }
/**
 * One match, in the order of `buildTree`. Players and names follow from `seeds` and the winners before it. `wait`: a player is not known yet;
 * `ready`: both are, `left` ms remain; `live`: they play; `done`: `winner` is a player's index, null when both were gone.
 */
export interface TourMatchView { st: 'wait' | 'ready' | 'live' | 'done'; ready: [boolean, boolean]; left: number; score: [number, number]; sets: [number, number]; winner: number | null; how: TourHow | null; /** The two devices disagreed: this is the repeat. */ again: boolean }
/** `gone`: the loser was not there or gave up; `drawn`: by lot. */
export type TourHow = 'played' | 'gone' | 'drawn';

/** Why a socket ends: the client shows it, except `moved` (another page of this player took the place). */
export type TourEnd = 'kicked' | 'banned' | 'closed' | 'not-found' | 'full' | 'started' | 'limit' | 'bad-request' | 'moved' | 'pass' | 'left';
/** A running match this player may watch (#2895): `match` in the order of the bracket, `id` for the `open` of `/watch`, `sim`: the simulation version that plays it, `full`: no place left. */
export interface TourWatch { match: number; id: string; sim: number; full: boolean }
export type TourServerMsg =
  /** `watch`: the pass that `open` of `/watch` needs for the matches of this tournament; absent where nobody can watch. */
  | { t: 'joined'; you: number; seat: string; token: string; code: string; watch?: string }
  /** The room; after the start only `on` changes. `host`: a player's id, null after the start. */
  | ({ t: 'room'; host: number | null; players: TourPlayerView[] } & TourSettings)
  /** `seeds`: indices into `players` in drawing order. Not sent to a player whose match runs. */
  | { t: 'bracket'; seeds: number[]; matches: TourMatchView[]; watch?: TourWatch[] }
  | { t: 'score'; match: number; score: [number, number]; sets: [number, number] }
  /** Both are ready: the seat in the match room. */
  | { t: 'pair'; match: number; run: number; code: string; seat: string; role: 'host' | 'guest' }
  | { t: 'log'; run: number }
  /** Does this page still play the match? */
  | { t: 'ask'; run: number }
  /** To the winner only, after the end: the server booked this gold for first place. */
  | { t: 'prize'; gold: number }
  | { t: 'end'; reason: TourEnd };

/** `POST /tournament/pass`: a single-use pass for the socket, bound to the account or the guest device that asked. */
export interface TourPass { pass: string }

/**
 * One room of `GET /tournament/rooms` that has not started. `room`: the join token. `look`: the host now; the name and the flag are those of the
 * account's profile on the server. `friend`: the host is a friend of the player who asked; a private room is only told to such a player.
 */
export interface TourRoomRow { room: string; look: WatchLook; friend: boolean; open: boolean; places: TourPlaces; taken: number; rules: string }
export interface TourRoomsReply { rooms: TourRoomRow[] }

const id = int(0, 0xffff), run = int(1, 0x7fffffff), u32 = int(0, 0xffffffff), points = pair(int(0, 9999));
const secret = pattern(/^[A-Za-z0-9_-]{16,64}$/);
const side: Check<0 | 1 | null> = nullable(lit(0, 1));
const places: Check<TourPlaces> = lit(...TOUR_PLACES);
const rulesCode: Check<string> = str(1, CUSTOM_KEYS.length + 8);
const code = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${TOUR_CODE_LENGTH}}$`);
const room: Check<string> = (v): v is string => secret(v) || pattern(code)(v);
export const isTourRoom = room;
export const isTourPass: Check<TourPass> = (v): v is TourPass => isObj(v) && secret(v.pass);

/** Looks are cleaned apart from these checks: a name keeps no control characters, and unknown fields do not pass. */
const anyLook = ((v: unknown): v is WatchLook => isObj(v));
type Client<T extends TourClientMsg['t']> = Extract<TourClientMsg, { t: T }>;
const CLIENT: Check<TourClientMsg> = tagged<TourClientMsg, 't'>('t', {
  create: exact<Client<'create'>>({ t: lit('create'), pass: secret, look: anyLook, places, rules: rulesCode, open: opt(bool) }),
  join: exact<Client<'join'>>({ t: lit('join'), pass: secret, look: anyLook, room, seat: opt(secret) }),
  settings: exact<Client<'settings'>>({ t: lit('settings'), places, rules: rulesCode, open: opt(bool) }),
  kick: exact<Client<'kick'>>({ t: lit('kick'), id }),
  ban: exact<Client<'ban'>>({ t: lit('ban'), id }),
  start: exact<Client<'start'>>({ t: lit('start') }),
  leave: exact<Client<'leave'>>({ t: lit('leave') }),
  ready: exact<Client<'ready'>>({ t: lit('ready'), match: int(0, 31) }),
  score: exact<Client<'score'>>({ t: lit('score'), run, score: points, sets: points }),
  result: exact<Client<'result'>>({ t: lit('result'), run, end: lit('over', 'left', 'none'), winner: side, score: points, sets: points, sum: u32 }),
  here: exact<Client<'here'>>({ t: lit('here'), run, seed: nullable(u32) }),
  log: exact<Client<'log'>>({ t: lit('log'), run, seed: u32, length: int(1, 648_000), sum: u32, part: int(0, TOUR_LOG_PARTS - 1), of: int(1, TOUR_LOG_PARTS), body: str(1, TOUR_LOG_PART) }),
});

/** A client message with a cleaned look and settings a room can play, or null. */
export function parseTourClientMsg(raw: string): TourClientMsg | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!CLIENT(v)) return null;
  if ((v.t === 'create' || v.t === 'settings') && !tourSettingsOk(v)) return null;
  if (v.t !== 'create' && v.t !== 'join') return v;
  const look = cleanWatchLook(v.look);
  return look?.name ? { ...v, look } : null;
}

/** The rooms of an answer with cleaned looks, or null when it is no answer of the list; a room this build cannot read is left out. */
export function readTourRooms(v: unknown): TourRoomRow[] | null {
  if (!isObj(v) || !Array.isArray(v.rooms)) return null;
  return v.rooms.flatMap((r: unknown): TourRoomRow[] => {
    if (!isObj(r) || !secret(r.room) || !bool(r.friend) || !bool(r.open) || !places(r.places) || !int(1, r.places)(r.taken) || !rulesCode(r.rules) || !tourSettingsOk({ places: r.places, rules: r.rules })) return [];
    const look = cleanWatchLook(r.look);
    return look?.name ? [{ room: r.room, look, friend: r.friend, open: r.open, places: r.places, taken: r.taken, rules: r.rules }] : [];
  });
}

const matchView: Check<TourMatchView> = exact<TourMatchView>({
  st: lit('wait', 'ready', 'live', 'done'), ready: pair(bool), left: int(0), score: points, sets: points, winner: nullable(int(0, 15)), how: nullable(lit('played', 'gone', 'drawn')), again: bool,
});
const watchView: Check<TourWatch> = exact<TourWatch>({ match: int(0, 31), id: str(1, 64), sim: int(0, 999_999), full: bool });
const ENDS: readonly TourEnd[] = ['kicked', 'banned', 'closed', 'not-found', 'full', 'started', 'limit', 'bad-request', 'moved', 'pass', 'left'];

/** What the server says, or null for a message this build cannot read. */
export function parseTourServerMsg(raw: string): TourServerMsg | null {
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!isObj(v)) return null;
  switch (v.t) {
    case 'joined': return id(v.you) && secret(v.seat) && secret(v.token) && room(v.code) ? { t: 'joined', you: v.you, seat: v.seat, token: v.token, code: v.code, ...(secret(v.watch) ? { watch: v.watch } : {}) } : null;
    case 'room': {
      if (!nullable(id)(v.host) || !places(v.places) || !rulesCode(v.rules) || !tourSettingsOk({ places: v.places, rules: v.rules }) || !Array.isArray(v.players) || v.players.length > v.places) return null;
      const players = v.players.flatMap((p: unknown): TourPlayerView[] => {
        const look = isObj(p) ? cleanWatchLook(p.look) : null;
        return look && isObj(p) && id(p.id) && bool(p.guest) && bool(p.on) ? [{ id: p.id, guest: p.guest, on: p.on, look }] : [];
      });
      return players.length === v.players.length ? { t: 'room', host: v.host, places: v.places, rules: v.rules, ...(v.open === true ? { open: true } : {}), players } : null;
    }
    case 'bracket': {
      const { seeds, matches, watch } = v;
      return list(int(0, 15), 16)(seeds) && new Set(seeds).size === seeds.length && seeds.every(s => s < seeds.length) && list(matchView, 16)(matches) ? { t: 'bracket', seeds, matches, ...(list(watchView, 16)(watch) ? { watch } : {}) } : null;
    }
    case 'score': return int(0, 31)(v.match) && points(v.score) && points(v.sets) ? { t: 'score', match: v.match, score: v.score, sets: v.sets } : null;
    case 'pair': return int(0, 31)(v.match) && run(v.run) && str(1, 16)(v.code) && str(16, 64)(v.seat) && lit('host', 'guest')(v.role) ? { t: 'pair', match: v.match, run: v.run, code: v.code, seat: v.seat, role: v.role } : null;
    case 'log': case 'ask': return run(v.run) ? { t: v.t, run: v.run } : null;
    case 'prize': return int(1, 9999)(v.gold) ? { t: 'prize', gold: v.gold } : null;
    case 'end': return { t: 'end', reason: ENDS.find(r => r === v.reason) ?? 'closed' };
    default: return null;
  }
}
