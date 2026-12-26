import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { WATCH_DELAY_MS, WATCH_LIST_MAX, WATCH_PART_TICKS, WATCH_SEND_TICKS, type WatchHead, type WatchInputs, type WatchKind, type WatchList, type WatchPlayerMsg, type WatchServerMsg } from '@wobble/shared';
import { FRAME_RECORD_BYTES, inputFrames, LIVE_INPUT_BOUNDS, scanInputBody, writeFrameRecord } from '@wobble/shared/match';
import type { Member, RoomView } from './rooms';

const PAIR_BYTES = 2 * FRAME_RECORD_BYTES;
/** A part arrives up to this long after its first tick was played, so it waits the rest of the delay here. */
const HOLD_MS = WATCH_DELAY_MS - WATCH_SEND_TICKS * 1000 / 60;
/** After the match: the last parts are still on their way at first, and nothing waits longer than the second value. */
const TAIL_MIN_MS = 1_000, TAIL_MAX_MS = 15_000;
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
  perMatch: number; total: number;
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
  head?: WatchHead; signedIn: boolean | null;
  account: string | null; /** Null until it is read. */ shows: boolean | null;
}
interface Part { until: number; sum?: number; at: number; raw: string }
interface Stream {
  id: string; kind: WatchKind; seats: Record<Role, Seat>;
  /** Points as the host counted them, oldest first; the list shows the last one that is old enough. */
  scores: { score: [number, number]; at: number }[];
  /** Host inputs up to tick `logged`; `records` are the frame records from `verified` on, which the guest has not confirmed yet. */
  parts: Part[]; logged: number; verified: number; records: Buffer;
  checks: Extract<WatchPlayerMsg, { t: 'watch-check' }>[];
  /** The tick at which the host had caught up with the match after the first viewer came; null until then. */
  live: number | null;
  /** Next part and since when its output stands still, per viewer. */
  viewers: Map<Viewer, { next: number; stuck: number | null; head: boolean }>;
  counted: { n: number; at: number };
  bytes: number;
  /** When the match ended. */ closing: number | null;
}

/**
 * Whether anybody may watch this match: the one place that decides it, for the list, for opening and while somebody watches. A seat
 * without an account may be watched; a seat with one only while the account shows its online status.
 */
const mayWatch = ({ seats }: Stream): boolean =>
  ROLES.every(role => { const { account, shows, signedIn } = seats[role]; return account === null ? signedIn === false : shows === true; });

const say = (viewer: Viewer, msg: WatchServerMsg): void => viewer.send(JSON.stringify(msg));

/** Matches as spectators see them: a growing input log per watched match, released only when both players sent the same and after the delay. In memory; a restart ends watching, not the match. */
export function createWatchHub({ now, perMatch, total, showsStatus }: WatchHubOptions): WatchHub {
  const byRoom = new Map<string, Stream>(), streams = new Set<Stream>();
  let held = 0;

  function ask(s: Stream, role: Role, on = s.viewers.size > 0): void {
    if (on && role === 'guest') s.checks = [];   // it starts again at `verified`
    const { member, key } = s.seats[role];
    member?.send(on ? { t: 'watch', key, on, from: role === 'host' ? s.logged : s.verified } : { t: 'watch', key, on });
  }
  function dismiss(s: Stream, reason: 'over' | 'unavailable'): void {
    for (const viewer of s.viewers.keys()) { say(viewer, { t: 'end', reason }); viewer.close(); }
    const asked = s.viewers.size > 0 && s.closing === null;
    s.viewers.clear();
    if (asked) for (const role of ROLES) ask(s, role, false);
  }
  function drop(s: Stream, reason: 'over' | 'unavailable'): void {
    dismiss(s, reason);
    streams.delete(s); held -= s.bytes;
    s.bytes = 0; s.parts = []; s.records = Buffer.alloc(0);
  }
  function seat(member: Member | null, token: string): Seat { return { member, token, key: randomUUID(), signedIn: null, account: null, shows: null }; }
  function create(kind: WatchKind, seats: Stream['seats']): Stream {
    const s: Stream = { id: randomUUID(), kind, seats, scores: [], parts: [], logged: 0, verified: 0, records: Buffer.alloc(0), checks: [], live: null, viewers: new Map(), counted: { n: 0, at: 0 }, bytes: 0, closing: null };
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
    const known = s.seats[role].head;
    if (known && known.seed !== head.seed) {
      if (s.closing !== null) return;
      const { host, guest } = s.seats;
      drop(s, 'over');
      s = create(s.kind, { host: { ...host }, guest: { ...guest } });
      byRoom.set(code, s);
    }
    Object.assign(s.seats[role], { head, signedIn });
    const { host, guest } = s.seats;
    if (host.head?.seed === guest.head?.seed && !agreed(s)) drop(s, 'unavailable');
  }

  function add(s: Stream, { from, n, body, sum }: WatchInputs): void {
    if (from !== s.logged) return;   // sent before the last `watch`
    if (!scanInputBody(body, n, LIVE_INPUT_BOUNDS)) { drop(s, 'unavailable'); return; }
    const records = Buffer.alloc(n * PAIR_BYTES), view = new DataView(records.buffer, records.byteOffset, records.length);
    let at = 0;
    for (const pair of inputFrames(body, n)) for (const f of pair) { writeFrameRecord(view, at, f); at += FRAME_RECORD_BYTES; }
    const raw = JSON.stringify({ t: 'inputs', from, n, body, ...(sum === undefined ? {} : { sum }) } satisfies WatchServerMsg);
    s.records = Buffer.concat([s.records, records]);
    s.logged += n;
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
      s.checks.shift(); s.records = Buffer.from(s.records.subarray(size)); s.verified = end;
      s.bytes -= size; held -= size;
    }
  }

  return {
    room(code, room) {
      const old = byRoom.get(code);
      if (!room?.running || room.kind === null) {
        if (old) old.closing ??= now();   // stays in `byRoom`: its last parts come after this
        if (!room) byRoom.delete(code);
        return;
      }
      const s = old && old.closing === null ? old : create(room.kind, { host: seat(null, room.seats.host), guest: seat(null, room.seats.guest) });
      byRoom.set(code, s);
      for (const role of ROLES) {
        const member = room[role], account = room.accounts?.[role];
        if (s.seats[role].member === member) continue;
        if (member && s.seats[role].token !== room.seats[role]) s.seats[role] = seat(null, room.seats[role]);
        s.seats[role].member = member;
        if (account !== undefined) take(s.seats[role], account);
        if (streams.has(s)) ask(s, role);
      }
    },
    receive(code, member, msg) {
      const s = byRoom.get(code ?? ''), role = ROLES.find(name => s?.seats[name].member === member);
      if (!s || !role) return;
      if (msg.t === 'watch-head') { if (streams.has(s) || s.seats[role].head?.seed !== msg.head.seed) introduce(code!, s, role, msg); return; }
      if (!streams.has(s)) return;
      if (msg.t === 'watch-score') {
        if (role === 'host' && s.closing === null) { s.scores.push({ score: msg.score, at: now() }); if (s.scores.length > SCORES_MAX) s.scores.shift(); }
      } else if (!s.viewers.size) return;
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
      if (s.viewers.size === 1) { s.live = null; for (const role of ROLES) ask(s, role); }
      return 'ok';
    },
    leave(viewer) {
      for (const s of streams) if (s.viewers.delete(viewer) && !s.viewers.size && s.closing === null) for (const role of ROLES) ask(s, role);
    },
    pump() {
      const at = now();
      for (const s of streams) {
        if (s.viewers.size && !mayWatch(s)) dismiss(s, 'unavailable');
        const head = agreed(s);
        let released = s.parts.findIndex(p => p.until > s.verified || at < p.at + HOLD_MS);
        if (released < 0) released = s.parts.length;
        const to = s.parts[released - 1]?.until ?? 0, ready = to >= (s.live ?? (s.closing === null ? Infinity : s.logged));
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
        if (s.closing === null) continue;
        const all = s.verified === s.logged && [...s.viewers.values()].every(v => v.next === s.parts.length);
        if (at - s.closing >= (all ? TAIL_MIN_MS : TAIL_MAX_MS)) drop(s, 'over');
      }
    },
    list(sim) {
      const all = [...streams].filter(s => listed(s) && agreed(s)!.sim === sim).map(s => ({ id: s.id, kind: s.kind, score: scoreOf(s), viewers: s.viewers.size, full: full(s), looks: agreed(s)!.looks }));
      // Free ones first, then what most people watch, then the newest: `streams` is in the order of their start.
      const matches = all.reverse().sort((a, b) => Number(a.full) - Number(b.full) || b.viewers - a.viewers).slice(0, WATCH_LIST_MAX);
      return { running: all.length, matches };
    },
  };
}
