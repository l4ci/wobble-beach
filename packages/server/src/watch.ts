import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { WATCH_DELAY_MS, WATCH_LIST_MAX, WATCH_PART_TICKS, type RankedMode, type WatchHead, type WatchInputs, type WatchKind, type WatchList, type WatchPlayerMsg, type WatchServerMsg } from '@wobble/shared';
import { FRAME_RECORD_BYTES, inputFrames, LIVE_INPUT_BOUNDS, scanInputBody, writeFrameRecord } from '@wobble/shared/match';
import type { Member, RoomView } from './rooms';

const PAIR_BYTES = 2 * FRAME_RECORD_BYTES;
/** After the match: how long its last parts may take when no side said how long it was, how long the wait for the next part is at most, and for all of them. */
const TAIL_MIN_MS = 1_000, TAIL_MAX_MS = 15_000, TAIL_TOTAL_MS = 180_000;
/** A player without a connection for this long has left; the game gives up on them after the same time. */
const GONE_MS = 60_000;
/** The players go on sending for this long after the last spectator, so that nobody can switch them on and off all the time. */
const LINGER_MS = 30_000;
/** Input log one match and all matches together may hold in memory. Finger play for two hours is about 2 MB. */
const LOG_MAX_BYTES = 2 * 1024 * 1024, LOGS_MAX_BYTES = 64 * 1024 * 1024;
/** Points one match may have waiting for the list. */
const SCORES_MAX = 64;
/** Unsent output one spectator may hold before the next part waits, and how long it may stay that way. */
const BUFFER_MAX_BYTES = 64 * 1024, STUCK_MAX_MS = 10_000;
/** The spectators hear a new number of viewers at most this often. */
const COUNT_MS = 1_000;

/** One spectator's socket. */
export interface Viewer { send(raw: string): void; readonly buffered: number; close(): void }
export type OpenResult = 'ok' | 'not-found' | 'full';

export interface WatchHubOptions {
  now(): number;
  /** Most spectators of one match, and of all matches together. */
  perMatch: number; total: number; lingerMs?: number;
  /** Whether the account shows its online status; asked once when it takes a seat. A failed read counts as no. */
  showsStatus(account: string): Promise<boolean>;
}

export interface WatchHub {
  /** The rooms' `onRoom`. */
  room(code: string, room: RoomView | null): void;
  /** A watch message of `member`, who sits in room `code`. */
  receive(code: string | undefined, member: Member, msg: WatchPlayerMsg): void;
  /** `account` plays on the seat that got `key`. */
  claim(key: string, account: string): void;
  /** The account set 'Show my status to friends', or is gone (`false`). */
  showStatus(account: string, show: boolean): void;
  open(id: string, viewer: Viewer): OpenResult;
  leave(viewer: Viewer): void;
  /** Sends every viewer what is agreed on and old enough. */
  pump(): void;
  /** The running matches anybody may watch that simulation version `sim` plays. */
  list(sim: number): WatchList;
}

type Role = 'host' | 'guest';
const ROLES: readonly Role[] = ['host', 'guest'];
/** One player. `token`: the room's seat, the same after a reconnect; `key`: its public counterpart for `claim`. */
interface Seat {
  member: Member | null; token: string; key: string;
  head?: WatchHead; /** Of the match it last spoke of; stays when the match is dropped. */ seed?: number; signedIn: boolean | null;
  /** Since when nobody sits here. */ gone: number | null;
  account: string | null; /** Null until it is read. */ shows: boolean | null;
}
interface Part { until: number; sum?: number; at: number; raw: string }
interface Stream {
  id: string; kind: WatchKind; seats: Record<Role, Seat>;
  /** The queue of a ranked match (#2926), from the room and so from the server's own pass, not from what the games say. */
  mode: RankedMode | undefined;
  /** Points as the host counted them, oldest first; the list shows the last one that is old enough. */
  scores: { score: [number, number]; at: number }[];
  /** Host inputs up to tick `logged`; `records` are the frame records from `verified` on, which the guest has not confirmed yet. */
  parts: Part[]; logged: number; verified: number; records: Buffer;
  checks: Extract<WatchPlayerMsg, { t: 'watch-check' }>[];
  /** Whether the players send, and since when nobody watches while they do. */
  on: boolean; idle: number | null;
  /** The tick at which the host had caught up with the match after the first viewer came; null until then. */
  live: number | null;
  /** Next part and since when its output stands still, per viewer. */
  viewers: Map<Viewer, { next: number; stuck: number | null; head: boolean }>;
  counted: { n: number; at: number };
  bytes: number;
  /** When the match ended, and when something of it last came in. */ closing: number | null; heard: number;
  /** How many ticks it had, once a player says so: the smaller number, which both sides have. */ total: number | null;
  /** The room said that no match runs: the next one there is another. */ stopped: boolean;
}

/**
 * Whether anybody may watch this match: the one place that decides it, for the list, for opening and while somebody watches. A seat
 * without an account may be watched; a seat with one only while the account shows its online status.
 */
const mayWatch = ({ seats }: Stream): boolean =>
  ROLES.every(role => { const { account, shows, signedIn } = seats[role]; return account === null ? signedIn === false : shows === true; });

const say = (viewer: Viewer, msg: WatchServerMsg): void => viewer.send(JSON.stringify(msg));

/** Matches as spectators see them: a growing input log per watched match, released only when both players sent the same and after the delay. In memory; a restart ends watching, not the match. */
export function createWatchHub({ now, perMatch, total, showsStatus, lingerMs = LINGER_MS }: WatchHubOptions): WatchHub {
  const byRoom = new Map<string, Stream>(), streams = new Set<Stream>();
  let held = 0;

  function ask(s: Stream, role: Role, on = s.on): void {
    if (on && role === 'guest') s.checks = [];   // it starts again at `verified`
    const { member, key } = s.seats[role];
    member?.send(on ? { t: 'watch', key, on, from: role === 'host' ? s.logged : s.verified } : { t: 'watch', key, on });
  }
  /** Switches the stream of both players. */
  function turn(s: Stream, on: boolean): void {
    if (s.on === on) return;
    s.on = on;
    if (on) s.live = null;
    for (const role of ROLES) ask(s, role);
  }
  function dismiss(s: Stream, reason: 'over' | 'unavailable'): void {
    for (const viewer of s.viewers.keys()) { say(viewer, { t: 'end', reason }); viewer.close(); }
    s.viewers.clear();
    if (s.closing === null) turn(s, false);
  }
  function drop(s: Stream, reason: 'over' | 'unavailable'): void {
    dismiss(s, reason);
    streams.delete(s); held -= s.bytes;
    s.bytes = 0; s.parts = []; s.records = Buffer.alloc(0); s.scores = [];
    // The room may stay for hours: who played does not.
    for (const role of ROLES) delete s.seats[role].head;
  }
  function seat(member: Member | null, token: string): Seat { return { member, token, key: randomUUID(), signedIn: null, gone: null, account: null, shows: null }; }
  function create(kind: WatchKind, mode: RankedMode | undefined, seats: Stream['seats']): Stream {
    const s: Stream = { id: randomUUID(), kind, mode, seats, scores: [], parts: [], logged: 0, verified: 0, records: Buffer.alloc(0), checks: [], on: false, idle: null, live: null, viewers: new Map(), counted: { n: 0, at: 0 }, bytes: 0, closing: null, heard: 0, total: null, stopped: false };
    streams.add(s);
    return s;
  }
  function take(s: Seat, account: string): void {
    if (s.account === account && s.shows !== null) return;
    s.account = account; s.shows = null;
    // A switch set while this read runs is newer than its answer.
    showsStatus(account).then(shows => { if (s.account === account) s.shows ??= shows; }, () => {});
  }
  const agreed = ({ seats: { host, guest } }: Stream): WatchHead | null => (host.head && isDeepStrictEqual(host.head, guest.head) ? host.head : null);
  const listed = (s: Stream): boolean => s.closing === null && agreed(s) !== null && mayWatch(s);
  const full = (s: Stream): boolean => s.viewers.size >= perMatch || [...streams].reduce((n, x) => n + x.viewers.size, 0) >= total;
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
      const { host, guest } = s.seats, asked = s.on, next = create(s.kind, s.mode, { host: { ...host, head: undefined, seed: undefined }, guest: { ...guest, head: undefined, seed: undefined } });
      byRoom.set(code, next);
      // An ended match shows its last ticks to who watches; its players speak of the next one now.
      if (s.closing === null) drop(s, 'over'); else if (asked) for (const side of ROLES) ask(next, side);
      s = next;
    }
    Object.assign(s.seats[role], { head, signedIn, seed: head.seed });
    const { host, guest } = s.seats;
    if (host.seed === guest.seed && !agreed(s)) drop(s, 'unavailable');
  }

  function add(s: Stream, { from, n, body, sum }: WatchInputs): void {
    if (from !== s.logged) return;   // sent before the last `watch`
    if (!scanInputBody(body, n, LIVE_INPUT_BOUNDS)) { drop(s, 'unavailable'); return; }
    const records = Buffer.alloc(n * PAIR_BYTES), view = new DataView(records.buffer, records.byteOffset, records.length);
    let at = 0;
    for (const pair of inputFrames(body, n)) for (const f of pair) { writeFrameRecord(view, at, f); at += FRAME_RECORD_BYTES; }
    const raw = JSON.stringify({ t: 'inputs', from, n, body, ...(sum === undefined ? {} : { sum }) } satisfies WatchServerMsg);
    s.records = Buffer.concat([s.records, records]);
    s.logged += n; s.heard = now();
    if (n < WATCH_PART_TICKS) s.live ??= s.logged;   // a full part: more is waiting on the host
    s.parts.push({ until: s.logged, sum, at: now(), raw });
    const bytes = raw.length + records.length;
    s.bytes += bytes; held += bytes;
    if (s.bytes > LOG_MAX_BYTES || held > LOGS_MAX_BYTES) drop(s, 'unavailable');
  }
  /** Compares the inputs of the host with what the guest says it has, as far as both are here. */
  function verify(s: Stream): void {
    for (let c = s.checks[0]; c && c.from + c.n <= s.logged; c = s.checks[0]) {
      const end = c.from + c.n, size = c.n * PAIR_BYTES, sum = s.parts.find(p => p.until === end)?.sum;
      if (createHash('sha256').update(s.records.subarray(0, size)).digest('hex') !== c.digest || (sum !== undefined && c.sum !== undefined && sum !== c.sum)) { drop(s, 'unavailable'); return; }
      s.checks.shift(); s.records = Buffer.from(s.records.subarray(size)); s.verified = end; s.heard = now();
      s.bytes -= size; held -= size;
    }
  }

  function pumpOne(s: Stream, at: number): void {
    if (s.closing === null && ROLES.some(role => at - (s.seats[role].gone ?? at) >= GONE_MS)) s.closing = at;
    if (s.viewers.size && !mayWatch(s)) dismiss(s, 'unavailable');
    if (s.viewers.size) s.idle = null;
    else if (s.closing !== null) { drop(s, 'over'); return; }
    else if (s.on && at - (s.idle ??= at) >= lingerMs) { s.idle = null; turn(s, false); }
    const head = agreed(s), known = s.parts.filter(p => p.until <= s.verified);
    const held = known.findIndex(p => at < p.at + WATCH_DELAY_MS), released = held < 0 ? known.length : held;
    // A part arrives with its last tick, so the whole delay runs from there.
    const to = known[released - 1]?.until ?? 0, end = known.at(-1)?.until ?? 0, whole = s.total !== null && s.verified >= s.total;
    const ready = to >= (s.closing !== null && whole ? end : s.live ?? (s.closing !== null && s.total === null ? s.logged : Infinity));
    if (s.viewers.size !== s.counted.n && at - s.counted.at >= COUNT_MS) {
      s.counted = { n: s.viewers.size, at };
      for (const [viewer, v] of s.viewers) if (v.head) say(viewer, { t: 'viewers', n: s.viewers.size });
    }
    for (const [viewer, v] of s.viewers) {
      if (!head) break;
      if (!v.head) {
        if (!ready) continue;
        v.head = true; say(viewer, { t: 'match', kind: s.kind, head, to, viewers: s.viewers.size });
      }
      while (v.next < released && viewer.buffered <= BUFFER_MAX_BYTES) { viewer.send(s.parts[v.next++]!.raw); v.stuck = null; }
      if (v.next < released && at - (v.stuck ??= at) > STUCK_MAX_MS) { s.viewers.delete(viewer); viewer.close(); }
    }
    if (s.closing === null) return;
    const seen = [...s.viewers.values()].every(v => v.next >= known.length), quiet = at - Math.max(s.closing, s.heard), all = at - s.closing;
    if ((seen && (whole || (s.total === null && s.verified === s.logged && all >= TAIL_MIN_MS))) || quiet >= TAIL_MAX_MS || all >= TAIL_TOTAL_MS) drop(s, 'over');
  }

  return {
    room(code, room) {
      const old = byRoom.get(code);
      if (!room?.running || room.kind === null) {
        if (old) { old.closing ??= now(); old.stopped = true; }   // stays in `byRoom`: its last parts come after this
        if (!room) byRoom.delete(code);
        return;
      }
      const s = old && !old.stopped ? old : create(room.kind, room.mode, { host: seat(null, room.seats.host), guest: seat(null, room.seats.guest) });
      byRoom.set(code, s);
      for (const role of ROLES) {
        const member = room[role], account = room.accounts?.[role];
        if (s.seats[role].member === member) { if (!member) s.seats[role].gone ??= now(); continue; }
        if (member && s.seats[role].token !== room.seats[role]) s.seats[role] = seat(null, room.seats[role]);
        s.seats[role].member = member; s.seats[role].gone = member ? null : now();
        if (account !== undefined) take(s.seats[role], account);
        if (streams.has(s)) ask(s, role);
      }
    },
    receive(code, member, msg) {
      const s = byRoom.get(code ?? ''), role = ROLES.find(name => s?.seats[name].member === member);
      if (!s || !role) return;
      if (msg.t === 'watch-head') { if (streams.has(s) || s.seats[role].seed !== msg.head.seed) introduce(code!, s, role, msg); return; }
      if (!streams.has(s)) return;
      if (msg.t === 'watch-score') {
        if (role === 'host' && s.closing === null) { s.scores.push({ score: msg.score, at: now() }); if (s.scores.length > SCORES_MAX) s.scores.shift(); }
      } else if (msg.t === 'watch-account') s.seats[role].signedIn = msg.signedIn;
      else if (msg.t === 'watch-end') { s.closing ??= now(); s.total = Math.min(s.total ?? Infinity, msg.ticks); }
      else if (!s.on) return;
      else if (msg.t === 'watch-inputs') { if (role === 'host') { add(s, msg); verify(s); } }
      else if (role === 'guest' && msg.from === (s.checks.at(-1) ? s.checks.at(-1)!.from + s.checks.at(-1)!.n : s.verified) && s.checks.length < 2_000) { s.checks.push(msg); verify(s); }
    },
    claim(key, account) {
      for (const s of streams) for (const role of ROLES) if (s.seats[role].key === key) take(s.seats[role], account);
    },
    showStatus(account, show) {
      for (const s of streams) for (const role of ROLES) if (s.seats[role].account === account) s.seats[role].shows = show;
    },
    open(id, viewer) {
      const s = [...streams].find(x => x.id === id);
      if (!s || !listed(s)) return 'not-found';
      if (full(s)) return 'full';
      s.viewers.set(viewer, { next: 0, stuck: null, head: false });
      turn(s, true);
      return 'ok';
    },
    leave(viewer) {
      for (const s of streams) s.viewers.delete(viewer);
    },
    pump() {
      const at = now();
      for (const s of streams) {
        try { pumpOne(s, at); } catch (e) {
          // This match cannot be shown; the others can.
          console.error(JSON.stringify({ event: 'watch-failed', error: e instanceof Error ? e.name : typeof e }));
          const viewers = [...s.viewers.keys()];
          s.viewers.clear(); turn(s, false); drop(s, 'unavailable');
          for (const viewer of viewers) viewer.close();
        }
      }
    },
    list(sim) {
      const all = [...streams].filter(s => listed(s) && agreed(s)!.sim === sim).map(s => ({ id: s.id, kind: s.kind, ...(s.mode === 'turbo' ? { turbo: true as const } : {}), score: scoreOf(s), viewers: s.viewers.size, full: full(s), looks: agreed(s)!.looks }));
      // Free ones first, then what most people watch, then the newest: `streams` is in the order of their start.
      const matches = all.reverse().sort((a, b) => Number(a.full) - Number(b.full) || b.viewers - a.viewers).slice(0, WATCH_LIST_MAX);
      return { running: all.length, matches };
    },
  };
}
