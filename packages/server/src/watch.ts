import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { WATCH_DELAY_MS, WATCH_LIST_MAX, WATCH_PART_TICKS, type FriendMatch, type RankedMode, type Spectators, type WatchHead, type WatchInputs, type WatchList, type WatchPlayerMsg, type WatchRole, type WatchServerMsg } from '@wobble/shared';
import { encodeInputBody, FRAME_RECORD_BYTES, inputFrames, PLAIN_INPUT_BOUNDS, scanInputBody, writeFrameRecord } from '@wobble/shared/match';
import type { Member, RoomView } from './rooms';

const PAIR_BYTES = 2 * FRAME_RECORD_BYTES;
/** After the match: how long its last parts may take when no side said how long it was, how long the wait for the next part is at most, and for all of them. */
const TAIL_MIN_MS = 1_000, TAIL_MAX_MS = 15_000, TAIL_TOTAL_MS = 180_000;
/** A player without a connection for this long has left; the game gives up on them after the same time. */
const GONE_MS = 60_000;
/** How long the spectators of a match wait for its rematch. */
const REMATCH_MS = 180_000;
/** How long before the first word on a match the claim for one of its seats can arrive. */
const CLAIM_AHEAD_MS = 5_000;
/** The players go on sending for this long after the last spectator, so that nobody can switch them on and off all the time. */
const LINGER_MS = 30_000;
/** Input log one match and all matches together may hold in memory. Finger play for two hours is about 2 MB. */
const LOG_MAX_BYTES = 2 * 1024 * 1024, LOGS_MAX_BYTES = 64 * 1024 * 1024;
/** Points one match may have waiting for the list. */
const SCORES_MAX = 64;
/** Unsent output one spectator may hold before the next part waits, and how long it may stay that way. */
const BUFFER_MAX_BYTES = 64 * 1024, STUCK_MAX_MS = 10_000;
/** The number of spectators changes at most this often for the players, the spectators and the list. The first one counts at once. */
const COUNT_MS = 5_000;

/** One spectator's socket. */
export interface Viewer { send(raw: string): void; readonly buffered: number; close(): void }
export type OpenResult = 'ok' | 'not-found' | 'full';
/** Who asks: a signed-in account and the session (its hash) it signed in with. The account is null once that session ended. */
export interface Watcher { account: string | null; readonly session: string; /** The tournament between devices this player is in (#2895). */ tour?: string }
/** A running match of a tournament that its players may watch. `code`: its room, for the server alone. */
export interface TourLive { code: string; id: string; sim: number; full: boolean }

export interface WatchHubOptions {
  now(): number;
  /** Most spectators of one match, and of all matches together. */
  perMatch: number; total: number; lingerMs?: number;
  /** Whether the account shows its online status, and its friends (account ids); asked when it takes a seat. Nothing found or a failed read counts as hidden and without friends. */
  player(account: string): Promise<{ showStatus: boolean; friends: readonly string[] } | null>;
}

export interface WatchHub {
  /** The rooms' `onRoom`. */
  room(code: string, room: RoomView | null): void;
  /** A watch message of `member`, who sits in room `code`. True for inputs that brought a watched match further. */
  receive(code: string | undefined, member: Member, msg: WatchPlayerMsg): boolean;
  /** `account`, signed in with this session (its hash), plays on the seat that got `key`. */
  claim(key: string, account: string, session: string): void;
  /** The account set 'Show my status to friends', or is gone (`false`). */
  showStatus(account: string, show: boolean): void;
  /** The friends of the account after a friendship began or ended. */
  setFriends(account: string, friends: readonly string[]): void;
  /** A pass for the signed-in `account`: with it `list` and `open` know who asks, until it is retired. */
  pass(account: string, session: string): string;
  /** Ends a pass. Who watches already goes on. */
  retire(pass: string): void;
  /** A pass for one player of the tournament `tour`: `open` takes it for the matches of that tournament. */
  tourPass(tour: string): string;
  /** Ends such a pass and what is watched with it. */
  revoke(pass: string): void;
  /** The running matches of a tournament its players may watch. */
  tourMatches(tour: string): TourLive[];
  /** These people are signed out: their passes end, what they watch goes on only as far as it may without an account, and nobody watches a private match they play. */
  signOut(who: (watcher: Watcher) => boolean): void;
  /** The match of each account that its friends may watch. */
  matches(): Map<string, FriendMatch>;
  open(id: string, viewer: Viewer, pass?: string): OpenResult;
  leave(viewer: Viewer): void;
  /** Sends every viewer what is agreed on and old enough. */
  pump(): void;
  /** The running matches the asking person may watch that simulation version `sim` plays. */
  list(sim: number, pass?: string): WatchList;
}

type Role = 'host' | 'guest';
const ROLES: readonly Role[] = ['host', 'guest'];
/** One player. `token`: the room's seat, the same after a reconnect; `key`: its public counterpart for `claim`. */
interface Seat {
  member: Member | null; token: string; key: string;
  head?: WatchHead; /** Of the match it last spoke of; stays when the match is dropped. */ seed?: number; signedIn: boolean | null;
  /** Since when nobody sits here. */ gone: number | null; /** The connection was lost: the player did not leave. */ lost: boolean;
  account: string | null; /** Its session, and whether that has ended since. */ session: string | null; out: boolean; /** When it was claimed. */ claimed: number; /** Null until it is read, as are the friends. */ shows: boolean | null; friends: Set<string> | null;
  /** The latest read of both; an earlier one that still runs does not count. */ read: number;
}
interface Part { until: number; sum?: number; at: number; raw: string }
interface Stream {
  id: string; code: string; /** Null: private. */ kind: RoomView['kind']; seats: Record<Role, Seat>;
  /** Who sends the inputs; the other one confirms them. */ sender: Role;
  /** The queue of a ranked match (#2926), from the room and so from the server's own pass, not from what the games say. */
  mode: RankedMode | undefined;
  /** The host's word on who may watch, from the room, so it outlives connections and matches. */
  spectators: Spectators | undefined;
  /** The tournament between devices it belongs to; from the room. */
  tour: string | undefined;
  /** Points as the host counted them, oldest first; the list shows the last one that is old enough. */
  scores: { score: [number, number]; at: number }[];
  /** Inputs up to tick `logged`, and how far each side has said what they were. `records` are the frame records of the ticks that only one side has said. */
  parts: Part[]; logged: number; said: Record<Role, number>; records: Buffer;
  checks: Extract<WatchPlayerMsg, { t: 'watch-check' }>[];
  /** Whether the players send, and since when nobody watches while they do. */
  on: boolean; idle: number | null;
  /** The tick at which the sender had caught up with the match after the first viewer came; null until then. */
  live: number | null;
  /** Next part and since when its output stands still, per viewer. */
  viewers: Map<Viewer, { next: number; stuck: number | null; head: boolean; who: Watcher | null }>;
  /** The number of viewers everybody is told, and since when. */ counted: { n: number; at: number };
  bytes: number;
  /** When the match ended, and when something of it last came in. */ closing: number | null; heard: number;
  /** How many ticks it had, once a player says so: the smaller number, which both sides have. */ total: number | null;
  /** The room said that no match runs: the next one there is another. */ stopped: boolean;
}

/**
 * Whether `viewer` (an account, or null without one) may watch this match: the one place that decides it, for the list, for opening,
 * while somebody watches, for a rematch and for what friends are told. A public match unless its host chose `none`; a private one (no
 * `kind`) only for a friend of one of the players, and only when its host said `friends`, so never that of a client that does not know
 * the choice, nor once a player signed out of the account they play with. A match of a tournament between devices is private too, but
 * for the players of that tournament (`tour`) and for nobody else, friends included. A seat without an account may be watched; a seat with one only while the account shows its online status.
 */
export const mayWatch = ({ kind, seats, spectators, tour }: Pick<Stream, 'spectators' | 'kind'> & { tour?: string; seats: Record<Role, Pick<Seat, 'account' | 'shows' | 'signedIn' | 'friends' | 'out'>> }, viewer: string | null, of?: string): boolean =>
  (tour !== undefined ? tour === of && spectators === 'friends' && ROLES.every(role => !seats[role].out) : kind === null ? spectators === 'friends' && viewer !== null && ROLES.every(role => !seats[role].out) && ROLES.some(role => seats[role].friends?.has(viewer)) : spectators !== 'none') && ROLES.every(role => { const { account, shows, signedIn } = seats[role]; return account === null ? signedIn === false : shows === true; });

/** One friend of the player on this seat, or null: what one may watch, all of them may. */
const friendOf = ({ friends }: Pick<Seat, 'friends'>): string | null => { for (const id of friends ?? []) return id; return null; };
/** Whether there is anybody at all who may watch it. */
const watchable = (s: Stream): boolean => mayWatch(s, friendOf(s.seats.host) ?? friendOf(s.seats.guest), s.tour);

const other = (role: Role): Role => (role === 'host' ? 'guest' : 'host');
/** Nobody can confirm the inputs, because the connection of the one who does is away. They count without that then, and are compared when it is back. */
const alone = ({ seats, sender }: Stream): boolean => { const s = seats[other(sender)]; return s.member === null && s.lost; };
/** How far both sides have said the same. */
const verified = ({ said }: Stream): number => Math.min(said.host, said.guest);
/** How far spectators may see the inputs. */
const trusted = (s: Stream): number => (alone(s) ? s.said[s.sender] : verified(s));

const report = (e: unknown): void => { console.error(JSON.stringify({ event: 'watch-failed', error: e instanceof Error ? e.name : typeof e })); };
const say = (viewer: Viewer, msg: WatchServerMsg): void => viewer.send(JSON.stringify(msg));

/** Matches as spectators see them: a growing input log per watched match, released after the delay and, while both players are connected, only when both sent the same. In memory; a restart ends watching, not the match. */
export function createWatchHub({ now, perMatch, total, player, lingerMs = LINGER_MS }: WatchHubOptions): WatchHub {
  const byRoom = new Map<string, Stream>(), streams = new Set<Stream>();
  /** Rooms with both players in them, and who waits there for a rematch. */
  const paired = new Set<string>(), waiting = new Map<Viewer, { code: string; until: number; who: Watcher | null }>();
  const passes = new Map<string, Watcher>();
  let held = 0;
  /** The last match of a room too when it is over: the account for a rematch can be claimed before the players speak of it. */
  const played = (): Set<Stream> => new Set([...streams, ...byRoom.values()]);

  function weigh(s: Stream, bytes: number): void { s.bytes += bytes; held += bytes; }
  function ask(s: Stream, role: Role, on = s.on): void {
    const { member, key } = s.seats[role], as: WatchRole = role === s.sender ? 'inputs' : 'check';
    if (on && as === 'check') s.checks = [];   // it starts again
    member?.send(on ? { t: 'watch', key, on, as, from: s.said[role] } : { t: 'watch', key, on });
  }
  /** The other player sends the inputs once the connection of their sender is away, and goes on doing so. */
  function takeOver(s: Stream): boolean {
    const from = s.seats[s.sender], to = other(s.sender);
    if (from.member || !from.lost || !s.seats[to].member) return false;
    s.sender = to; s.checks = [];   // digests of the one who sends now
    return true;
  }
  /** Switches the stream of both players. */
  function turn(s: Stream, on: boolean): void {
    if (s.on === on) return;
    s.on = on;
    if (!on) s.counted = { n: 0, at: now() };   // the players take it from the `watch` below
    if (on) { s.live = null; takeOver(s); }
    for (const role of ROLES) ask(s, role);
  }
  /** The room still plays this match, also when watching ends because a player was away too long. After the match its players may sit in another room, so they hear nothing more. */
  const playing = (s: Stream): boolean => s.closing === null || (!s.stopped && s.total === null && byRoom.get(s.code) === s);
  /** One number for the players, the spectators and the list. */
  function count(s: Stream): void {
    const n = s.viewers.size, at = now();
    if (n === s.counted.n || (s.counted.n > 0 && at - s.counted.at < COUNT_MS)) return;
    s.counted = { n, at };
    if (playing(s)) for (const role of ROLES) s.seats[role].member?.send({ t: 'viewers', n });
    for (const [viewer, v] of s.viewers) if (v.head) say(viewer, { t: 'viewers', n });
  }
  function dismiss(s: Stream, reason: 'over' | 'unavailable'): void {
    const stay = reason === 'over' && s.kind !== 'ranked' && s.tour === undefined && paired.has(s.code);
    for (const [viewer, { who }] of s.viewers) {
      if (stay) { waiting.set(viewer, { code: s.code, until: now() + REMATCH_MS, who }); say(viewer, { t: 'end', reason, rematch: true }); }
      else { say(viewer, { t: 'end', reason }); viewer.close(); }
    }
    s.viewers.clear();
    if (playing(s)) turn(s, false);
  }
  function drop(s: Stream, reason: 'over' | 'unavailable'): void {
    dismiss(s, reason);
    streams.delete(s); weigh(s, -s.bytes);
    s.parts = []; s.records = Buffer.alloc(0); s.scores = [];
    // The room may stay for hours: who played does not.
    for (const role of ROLES) delete s.seats[role].head;
  }
  function seat(member: Member | null, token: string): Seat { return { member, token, key: randomUUID(), signedIn: null, gone: null, lost: false, account: null, session: null, out: false, claimed: 0, shows: null, friends: null, read: 0 }; }
  /** The same seat for the next match. Who plays there is claimed again for each match, over another connection, so perhaps already. */
  function again(old: Seat): Seat {
    const next: Seat = { ...old, head: undefined, seed: undefined, account: null, shows: null, friends: null };
    if (old.account === null || now() - old.claimed > CLAIM_AHEAD_MS) return next;
    if (old.shows === null || !old.friends) take(next, old.account); else Object.assign(next, { account: old.account, shows: old.shows, friends: old.friends });
    return next;
  }
  function create(of: Pick<Stream, 'code' | 'kind' | 'mode' | 'spectators' | 'tour' | 'seats'>): Stream {
    const s: Stream = { id: randomUUID(), ...of, sender: 'host', scores: [], parts: [], logged: 0, said: { host: 0, guest: 0 }, records: Buffer.alloc(0), checks: [], on: false, idle: null, live: null, viewers: new Map(), counted: { n: 0, at: 0 }, bytes: 0, closing: null, heard: 0, total: null, stopped: false };
    streams.add(s);
    return s;
  }
  function take(s: Seat, account: string): void {
    if (s.account === account && s.shows !== null) return;
    s.account = account; s.shows = null; s.friends = null;
    read(s, account);
  }
  function read(s: Seat, account: string): void {
    const mine = ++s.read;
    // A switch set while this read runs is newer than its answer.
    player(account).then(found => { if (s.read !== mine) return; s.shows ??= found?.showStatus === true; s.friends ??= new Set(found?.friends); }, () => {});
  }
  const agreed = ({ seats: { host, guest } }: Stream): WatchHead | null => (host.head && isDeepStrictEqual(host.head, guest.head) ? host.head : null);
  /** A player has been away for as long as the game waits for one. */
  const gone = (s: Stream): boolean => ROLES.some(role => now() - (s.seats[role].gone ?? now()) >= GONE_MS);
  const listed = (s: Stream, viewer: string | null, tour?: string): boolean => s.closing === null && !gone(s) && agreed(s) !== null && mayWatch(s, viewer, tour);
  /** Whether no place is left. The view that `who` has already does not count: it ends when the new one opens. */
  const full = (s: Stream, who: Watcher | null = null): boolean => {
    const taken = (x: Stream): number => who ? [...x.viewers.values()].filter(v => v.who !== who).length : x.viewers.size;
    return taken(s) >= perMatch || [...streams].reduce((n, x) => n + taken(x), 0) >= total;
  };
  function scoreOf(s: Stream): [number, number] {
    const old = s.scores.filter(x => x.at + WATCH_DELAY_MS <= now()).length;
    if (old > 1) s.scores.splice(0, old - 1);
    return old ? s.scores[0]!.score : [0, 0];
  }
  /** What a player says about the match it plays. Another seed than before: a rematch, and the room never said that the match before it ended. */
  function introduce(code: string, s: Stream, role: Role, { head, signedIn }: Extract<WatchPlayerMsg, { t: 'watch-head' }>): void {
    const { seed } = s.seats[role];
    if (seed !== undefined && seed !== head.seed) {
      if (s.stopped) return;
      const { host, guest } = s.seats, asked = s.on, next = create({ code, kind: s.kind, mode: s.mode, spectators: s.spectators, tour: s.tour, seats: { host: again(host), guest: again(guest) } });
      byRoom.set(code, next);
      // An ended match shows its last ticks to who watches; its players speak of the next one now.
      if (s.closing === null) drop(s, 'over'); else if (asked) for (const side of ROLES) ask(next, side);
      s = next;
    }
    Object.assign(s.seats[role], { head, signedIn, seed: head.seed });
    const { host, guest } = s.seats;
    if (host.seed === guest.seed && !agreed(s)) drop(s, 'unavailable');
  }

  /** `role` has said what the ticks before `to` were. What both have said needs no comparison any more. */
  function said(s: Stream, role: Role, to: number): void {
    const before = verified(s);
    s.said[role] = to; s.heard = now();
    const done = (verified(s) - before) * PAIR_BYTES;
    if (done) { s.records = Buffer.from(s.records.subarray(done)); weigh(s, -done); }
  }
  /** Compares the next `n` ticks of `role` with what the other side said before. False: they differ, and the match cannot be shown. */
  function confirm(s: Stream, role: Role, n: number, same: (records: Buffer) => boolean, sum?: number): boolean {
    const from = s.said[role], end = from + n, first = verified(s), known = s.parts.find(p => p.until === end)?.sum;
    if (!same(s.records.subarray((from - first) * PAIR_BYTES, (end - first) * PAIR_BYTES)) || (known !== undefined && sum !== undefined && known !== sum)) { drop(s, 'unavailable'); return false; }
    said(s, role, end);
    return true;
  }
  /** Inputs from their sender. After a takeover the first of them are here already and count as its confirmation. True when the match got further by them. */
  function add(s: Stream, { from, n, body, sum }: WatchInputs): boolean {
    if (from !== s.said[s.sender]) return false;   // sent before the last `watch`
    if (!scanInputBody(body, n, PLAIN_INPUT_BOUNDS)) { drop(s, 'unavailable'); return false; }
    const frames = [...inputFrames(body, n)], records = Buffer.alloc(n * PAIR_BYTES), view = new DataView(records.buffer, records.byteOffset, records.length);
    let at = 0;
    for (const pair of frames) for (const f of pair) { writeFrameRecord(view, at, f); at += FRAME_RECORD_BYTES; }
    const old = Math.min(n, s.logged - from), size = old * PAIR_BYTES;
    if (old && !confirm(s, s.sender, old, known => known.equals(records.subarray(0, size)), old === n ? sum : undefined)) return false;
    if (n < WATCH_PART_TICKS) s.live ??= from + n;   // a full part: more is waiting on the player
    if (old === n) return true;
    const raw = JSON.stringify({ t: 'inputs', from: from + old, n: n - old, body: old ? encodeInputBody(frames.slice(old)) : body, ...(sum === undefined ? {} : { sum }) } satisfies WatchServerMsg);
    s.records = Buffer.concat([s.records, records.subarray(size)]);
    s.logged = from + n;
    s.parts.push({ until: s.logged, sum, at: now(), raw });
    weigh(s, raw.length + records.length - size);
    said(s, s.sender, s.logged);
    if (s.bytes > LOG_MAX_BYTES || held > LOGS_MAX_BYTES) { drop(s, 'unavailable'); return false; }
    return true;
  }
  /** Compares the inputs with the digests of the other side, as far as both are here. */
  function verify(s: Stream): void {
    const role = other(s.sender);
    for (let c = s.checks[0]; c && c.from + c.n <= s.logged; c = s.checks[0]) {
      const { n, digest, sum } = c;
      s.checks.shift();
      if (!confirm(s, role, n, known => createHash('sha256').update(known).digest('hex') === digest, sum)) return;
    }
  }

  function pumpOne(s: Stream, at: number): void {
    // The direct link of the players can outlive the connection of one of them: what still comes from the other one shows that they play.
    if (s.closing === null && gone(s) && !(s.viewers.size && alone(s) && at - s.heard < GONE_MS)) s.closing = at;
    if ((s.viewers.size || s.on) && !watchable(s)) dismiss(s, 'unavailable');   // the players stop at once too
    for (const [viewer, { who }] of s.viewers) if (!mayWatch(s, who?.account ?? null, who?.tour)) { s.viewers.delete(viewer); say(viewer, { t: 'end', reason: 'unavailable' }); viewer.close(); }
    if (s.viewers.size) s.idle = null;
    else if (s.closing !== null) { drop(s, 'over'); return; }
    else if (s.on && at - (s.idle ??= at) >= lingerMs) { s.idle = null; turn(s, false); }
    const head = agreed(s), known = s.parts.filter(p => p.until <= trusted(s));
    const held = known.findIndex(p => at < p.at + WATCH_DELAY_MS), released = held < 0 ? known.length : held;
    // A part arrives with its last tick, so the whole delay runs from there.
    const to = known[released - 1]?.until ?? 0, end = known.at(-1)?.until ?? 0, whole = s.total !== null && trusted(s) >= s.total;
    const ready = to >= (s.closing !== null && whole ? end : s.live ?? (s.closing !== null && s.total === null ? s.logged : Infinity));
    count(s);
    for (const [viewer, v] of s.viewers) {
      if (!head) break;
      if (!v.head) {
        if (!ready) continue;
        v.head = true; say(viewer, { t: 'match', id: s.id, kind: s.kind ?? 'private', head, to, viewers: s.counted.n });
      }
      while (v.next < released && viewer.buffered <= BUFFER_MAX_BYTES) { viewer.send(s.parts[v.next++]!.raw); v.stuck = null; }
      if (v.next < released && at - (v.stuck ??= at) > STUCK_MAX_MS) { s.viewers.delete(viewer); viewer.close(); }
    }
    if (s.closing === null) return;
    const seen = [...s.viewers.values()].every(v => v.next >= known.length), quiet = at - Math.max(s.closing, s.heard), all = at - s.closing;
    if ((seen && (whole || (s.total === null && trusted(s) === s.logged && all >= TAIL_MIN_MS))) || quiet >= TAIL_MAX_MS || all >= TAIL_TOTAL_MS) drop(s, 'over');
  }

  function admit(s: Stream, viewer: Viewer, who: Watcher | null): void {
    s.viewers.set(viewer, { next: 0, stuck: null, head: false, who });
    turn(s, true);
  }
  /** A pass has one view at a time, and the newest counts: a page that loads again does not wait for its old connection to end. */
  function replace(who: Watcher): void {
    for (const views of [waiting, ...[...streams].map(s => s.viewers)]) for (const [viewer, v] of views) {
      if (v.who !== who) continue;
      views.delete(viewer); say(viewer, { t: 'end', reason: 'unavailable' }); viewer.close();
    }
  }
  /** Who waits for a rematch gets it once it may be watched, or hears that none comes. */
  function follow(at: number): void {
    const joined = new Set<Stream>();
    for (const [viewer, { code, until, who }] of waiting) {
      const s = byRoom.get(code), next = s && listed(s, who?.account ?? null, who?.tour) && streams.has(s) ? s : null;
      if (!next && paired.has(code) && at < until) continue;
      waiting.delete(viewer);
      try {
        if (next && !full(next)) { admit(next, viewer, who); joined.add(next); }
        else { say(viewer, { t: 'end', reason: 'over' }); viewer.close(); }
      } catch (e) { report(e); viewer.close(); }   // the others still wait
    }
    for (const s of joined) count(s);   // once for all: the first number goes out at once, the next one 5 seconds later
  }

  return {
    room(code, room) {
      const old = byRoom.get(code);
      if (room?.host && room.guest) paired.add(code); else paired.delete(code);
      if (old && room) old.spectators = room.spectators;
      // Nobody may watch it, so nothing of it comes here: no stream begins. One that runs ends in `pumpOne`.
      const closed = room?.kind === null && room.spectators !== 'friends' && (!old || old.stopped);
      if (!room?.running || closed) {
        if (old) { old.closing ??= now(); old.stopped = true; }   // stays in `byRoom`: its last parts come after this
        if (!room) byRoom.delete(code);
        return;
      }
      const s = old && !old.stopped ? old : create({ code, kind: room.kind, mode: room.mode, spectators: room.spectators, tour: room.tour, seats: { host: seat(null, room.seats.host), guest: seat(null, room.seats.guest) } });
      byRoom.set(code, s);
      const fresh: Role[] = [];
      for (const role of ROLES) {
        const member = room[role], account = room.accounts?.[role];
        if (s.seats[role].member === member) { if (!member) s.seats[role].gone ??= now(); continue; }
        if (member && s.seats[role].token !== room.seats[role]) s.seats[role] = seat(null, room.seats[role]);
        s.seats[role].member = member; s.seats[role].gone = member ? null : now(); s.seats[role].lost = !member && room.held === role;
        if (account !== undefined) take(s.seats[role], account);
        if (member) fresh.push(role);
      }
      if (!streams.has(s)) return;
      const taken = takeOver(s);
      for (const role of ROLES) if (fresh.includes(role) || (taken && s.on && role === s.sender)) ask(s, role);
      if (s.counted.n) for (const role of fresh) room[role]?.send({ t: 'viewers', n: s.counted.n });
    },
    receive(code, member, msg) {
      const s = byRoom.get(code ?? ''), role = ROLES.find(name => s?.seats[name].member === member);
      if (!s || !role) return false;
      if (msg.t === 'watch-head') { if (streams.has(s) || s.seats[role].seed !== msg.head.seed) introduce(code!, s, role, msg); return false; }
      if (!streams.has(s)) return false;
      if (msg.t === 'watch-score') {
        if (role === 'host' && s.closing === null) { s.scores.push({ score: msg.score, at: now() }); if (s.scores.length > SCORES_MAX) s.scores.shift(); }
      } else if (msg.t === 'watch-account') s.seats[role].signedIn = msg.signedIn;
      else if (msg.t === 'watch-end') { s.closing ??= now(); s.total = Math.min(s.total ?? Infinity, msg.ticks); }
      else if (!s.on) return false;
      else if (msg.t === 'watch-inputs') {
        if (role !== s.sender || !add(s, msg)) return false;
        verify(s);
        return streams.has(s);
      } else if (role !== s.sender && msg.from === (s.checks.at(-1) ? s.checks.at(-1)!.from + s.checks.at(-1)!.n : s.said[role]) && s.checks.length < 2_000) { s.checks.push(msg); verify(s); }
      return false;
    },
    claim(key, account, session) {
      for (const s of played()) for (const role of ROLES) if (s.seats[role].key === key) { Object.assign(s.seats[role], { claimed: now(), session, out: false }); take(s.seats[role], account); }
    },
    showStatus(account, show) {
      for (const s of played()) for (const role of ROLES) if (s.seats[role].account === account) s.seats[role].shows = show;
    },
    setFriends(account, ids) {
      for (const s of played()) for (const role of ROLES) {
        const seat = s.seats[role];
        if (seat.account === account) seat.friends = new Set(ids);
        else if (seat.account === null) continue;
        else if (!seat.friends) read(seat, seat.account);   // the read that runs may be from before
        else if (ids.includes(seat.account)) seat.friends.add(account);
        else seat.friends.delete(account);
      }
    },
    pass(account, session) { const pass = randomBytes(16).toString('base64url'); passes.set(pass, { account, session }); return pass; },
    retire(pass) { passes.delete(pass); },
    tourPass(tour) { const pass = randomBytes(16).toString('base64url'); passes.set(pass, { account: null, session: '', tour }); return pass; },
    revoke(pass) { const watcher = passes.get(pass); if (watcher) watcher.tour = undefined; passes.delete(pass); },
    tourMatches(tour) { return [...streams].filter(s => listed(s, null, tour) && s.tour === tour).map(s => ({ code: s.code, id: s.id, sim: agreed(s)!.sim, full: full(s) })); },
    signOut(who) {
      for (const [pass, watcher] of passes) if (who(watcher)) { watcher.account = null; passes.delete(pass); }
      // Those whose pass ended before, with the presence socket of a hidden page.
      for (const { who: watcher } of [...waiting.values(), ...[...streams].flatMap(s => [...s.viewers.values()])]) if (watcher && who(watcher)) watcher.account = null;
      for (const s of played()) for (const role of ROLES) { const seat = s.seats[role]; if (seat.session !== null && who({ account: seat.account, session: seat.session })) seat.out = true; }
    },
    matches() {
      const found = new Map<string, FriendMatch>();
      for (const s of streams) for (const role of ROLES) {
        const { account } = s.seats[role], friend = friendOf(s.seats[role]);
        if (account !== null && friend !== null && listed(s, friend)) found.set(account, { id: s.id, sim: agreed(s)!.sim });
      }
      return found;
    },
    open(id, viewer, pass) {
      const s = [...streams].find(x => x.id === id), who = passes.get(pass ?? '') ?? null;
      if (!s || !listed(s, who?.account ?? null, who?.tour)) return 'not-found';
      if (full(s, who)) return 'full';
      if (who) replace(who);
      admit(s, viewer, who);
      count(s);
      return 'ok';
    },
    leave(viewer) {
      waiting.delete(viewer);
      for (const s of streams) s.viewers.delete(viewer);
    },
    pump() {
      const at = now();
      for (const s of streams) {
        try { pumpOne(s, at); } catch (e) {
          // This match cannot be shown; the others can.
          report(e);
          const viewers = [...s.viewers.keys()];
          s.viewers.clear(); turn(s, false); drop(s, 'unavailable');
          for (const viewer of viewers) viewer.close();
        }
      }
      follow(at);
    },
    list(sim, pass) {
      const viewer = passes.get(pass ?? '')?.account ?? null;
      const all = [...streams].filter(s => listed(s, viewer) && agreed(s)!.sim === sim).map(s => ({ id: s.id, kind: s.kind ?? 'private' as const, ...(s.mode === 'turbo' ? { turbo: true as const } : {}), score: scoreOf(s), viewers: s.counted.n, full: full(s), looks: agreed(s)!.looks }));
      // Those of friends first, then free ones, then what most people watch, then the newest: `streams` is in the order of their start.
      const matches = all.reverse().sort((a, b) => Number(b.kind === 'private') - Number(a.kind === 'private') || Number(a.full) - Number(b.full) || b.viewers - a.viewers).slice(0, WATCH_LIST_MAX);
      return { running: all.length, matches };
    },
  };
}
